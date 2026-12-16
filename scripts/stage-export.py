"""Reconcile a Checkpoint export and reviewed sheets, publishing only a new offline copy.

No extraction of arbitrary paths, running uploaded SQL, or combining alternative
representations of the same rows. Run from the repository root.
"""
import argparse
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
from collections import Counter
from contextlib import closing

PREFIX = "checkpoint-backup/"
MAX_BYTES = 512 * 1024 * 1024
BASE = Path("prisma/schema.prisma").read_text().split("model JournalEntry {")[0]
TABLES = set(re.findall(r"^model (\w+) \{", BASE, re.M))
SECURITY = {"User", "Setting", "BankCard", "CustomerSession", "MobileToken", "OtpCode"}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def read_only(path):
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    db.execute("PRAGMA trusted_schema=OFF")
    db.execute("PRAGMA query_only=ON")
    return db


def inventory(tar):
    members = {}
    total = 0
    for m in tar:
        if m.isdir():
            continue
        total += m.size
        require(m.isfile() and m.size >= 0 and total <= MAX_BYTES and len(members) < 200,
                "Invalid export member or size")
        require(m.name.startswith(PREFIX) and ".." not in m.name.split("/")
                and m.name not in members, "Unexpected or duplicate export path")
        members[m.name] = m
    for name in ("checkpoint.db", "checkpoint.json"):
        require(PREFIX + name in members, "A complete Checkpoint database export is required")
    require(not any(n.startswith(PREFIX+"checkpoint.db-") for n in members),
            "Use a consistent single-file backup")
    return members


def fingerprint(rows):
    # Compare multisets including repeats regardless of physical ordering.
    return Counter(hashlib.sha256(json.dumps(list(r), ensure_ascii=False,
                   separators=(",", ":"), allow_nan=False).encode()).digest() for r in rows)


def verify_source(tar, source):
    members = inventory(tar)
    with source.open("xb") as out:
        out.write(tar.extractfile(members[PREFIX + "checkpoint.db"]).read())
    records = json.load(tar.extractfile(members[PREFIX + "checkpoint.json"]))
    csv.field_size_limit(16 * 1024 * 1024)
    signatures = {}
    with closing(read_only(source)) as db:
        schema = db.execute("SELECT type,name,sql FROM sqlite_master WHERE type!='index'").fetchall()
        require({name for _, name, _ in schema} == TABLES == set(records)
                and all(t == "table" and sql.upper().startswith("CREATE TABLE") for t, _, sql in schema),
                "Unexpected schema or export tables")
        for table in sorted(TABLES):
            cols = [r[1] for r in db.execute(f'PRAGMA table_info("{table}")')]
            items = records[table]
            require(all(set(r) == set(cols) for r in items), f"Column mismatch in {table}")
            rows = db.execute(f'SELECT * FROM "{table}"')
            signatures[table] = fingerprint(rows)
            require(signatures[table] == fingerprint([r[k] for k in cols] for r in items),
                    f"JSON mismatch in {table}")
            csv_files = [m for name, m in members.items()
                         if re.fullmatch(PREFIX + r"csv/\d+-" + table + r"\.csv", name)]
            require(len(csv_files) == 1, f"CSV missing or repeated for {table}")
            with io.TextIOWrapper(tar.extractfile(csv_files[0]), encoding="utf-8-sig", newline="") as stream:
                reader = csv.reader(stream)
                require(next(reader, []) == cols and sum(1 for _ in reader) == len(items),
                        f"CSV header or count mismatch in {table}")
    print(f"PASS {len(signatures)} SQLite/JSON table fingerprints and CSV headers/counts", flush=True)
    return signatures


def verify_copy(path, original, hashes):
    with closing(read_only(path)) as db:
        require(db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
                and not db.execute("PRAGMA foreign_key_check").fetchone(), "Integrity error")
        for table in TABLES - SECURITY:
            require(fingerprint(db.execute(f'SELECT * FROM "{table}"')) == original[table],
                    f"Data drift in {table}")
        for table in ("CustomerSession", "MobileToken", "OtpCode"):
            require(not db.execute(f'SELECT 1 FROM "{table}"').fetchone(), "Live session detected")
        require(not db.execute("SELECT 1 FROM BankCard WHERE active OR cardNumber NOT LIKE '************%'").fetchone(),
                "Unmasked or active bank card")
        require(not db.execute("SELECT 1 FROM JournalLine GROUP BY entryId HAVING SUM(amount)<>0").fetchone(),
                "Unbalanced journal")
        require(not db.execute("""SELECT 1 FROM Customer c LEFT JOIN JournalLine l
            ON l.account='paid:'||c.id GROUP BY c.id
            HAVING c.walletBalance + COALESCE(SUM(l.amount),0)<>0""").fetchone(), "Wallet mismatch")
        saved = {r[0] for r in db.execute("SELECT id FROM Document WHERE kind IN ('legacyWorkbook','legacyCashbook') AND state='review'")}
        require(saved == {"archive:"+h for h in hashes}, "Archive mismatch")
    print("PASS business records, wallet balances, journal, archives and session isolation")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--sheet", nargs=2, metavar=("XLSX", "REVIEWED_HASH"), action="append", default=[])
    args = parser.parse_args()
    os.umask(0o077)
    dest = args.destination.absolute()
    require(not dest.exists() and not dest.is_symlink() and dest.parent.is_dir(),
            "Choose a new private destination")
    require(not dest.resolve().is_relative_to(Path.cwd()), "Keep the copy outside the repository")
    require(os.environ.get("NODE_ENV") != "production", "Offline only")
    for _, code in args.sheet:
        require(re.fullmatch("[0-9a-f]{64}", code), "Use the reviewed preview hash")
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        source, stage = Path(tmp)/"source.db", Path(tmp)/"working.db"
        with tarfile.open(args.archive, "r:gz") as tar:
            original = verify_source(tar, source)
        env = dict(os.environ, CHECKPOINT_SANDBOX="1", CHECKPOINT_V2="1", CHECKPOINT_LIVE_PROVIDERS="0",
                   ALLOW_MOCK_GATEWAY="0", DATABASE_URL="file:"+str(stage))
        subprocess.run([sys.executable, "scripts/stage-backup.py", source, stage], env=env, check=True)
        for file, code in args.sheet:
            subprocess.run(["node_modules/.bin/tsx", "scripts/stage-archive.ts", file, code],
                           env=env, stdout=subprocess.DEVNULL, check=True)
        with closing(sqlite3.connect(stage)) as db:
            db.execute("PRAGMA trusted_schema=OFF")
            require(db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0] == 0, "Busy database")
            db.execute("PRAGMA journal_mode=DELETE")
        verify_copy(stage, original, [h for _, h in args.sheet])
        os.link(stage, dest)


if __name__ == "__main__":
    main()
