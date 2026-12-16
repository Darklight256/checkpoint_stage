"""Check failed publication and exercise the remote SQLite payload entirely locally."""
import os
from pathlib import Path
import runpy
import shlex
import shutil
import sqlite3
import subprocess
import sys
from unittest.mock import patch

root = Path(sys.argv[1])
assert root.name.startswith("checkpoint-") and (root/"qa.db").is_file()
source, target = root/"backup.db", root/"qa.db"
broken = root/"fraction.db"
shutil.copyfile(source, broken)
with sqlite3.connect(broken) as db:
    db.execute("UPDATE Customer SET walletBalance=10.5")
db.close()
for src, dst in [(source, target), (broken, root/"failed.db"), (target, root/"repeat.db")]:
    result = subprocess.run([sys.executable, "scripts/stage-backup.py", src, dst], capture_output=True)
    assert result.returncode != 0
    if dst != target:
        assert not dst.exists()
assert b"already upgraded" in result.stderr
print("PASS stage refuses overwrite, fractional wallet and repeat upgrade")

original = subprocess.run
def transport(args, **opts):
    if args[0] != "ssh":
        return original(args, **opts)
    assert "StrictHostKeyChecking=yes" in args
    assert args[-2] == "test.invalid"
    cmd = shlex.split(args[-1])
    assert cmd[:2] == ["python3", "-c"] and cmd[-1] == str(source)
    return original(cmd, **opts)

if hasattr(sqlite3.Connection, "serialize"):
    folder = root/"transport"
    with patch.object(subprocess, "run", transport), patch.object(sys, "argv",
            ["checkpoint-copy.py", "test.invalid", str(source), str(folder), "--port", "3031"]):
        runpy.run_path("scripts/checkpoint-copy.py", run_name="__main__")
    staged = folder/"staged.db"
    assert list(folder.iterdir()) == [staged] and not (staged.stat().st_mode & 0o077)
    with sqlite3.connect(staged) as db:
        assert db.execute("SELECT SUM(amount) FROM JournalLine WHERE account='paid:legacy'").fetchone()[0] == -57000
    db.close()
    print("PASS SQLite export with local transport substitute, restricted copy and reconciliation")

# Build synthetic multi-format snapshots. No external files or SQL dump execution.
import csv
import io
import json
import tarfile

fixture = root / "export.db"
shutil.copyfile(source, fixture)
with sqlite3.connect(fixture) as conn:
    conn.execute("INSERT INTO BankCard (id,cardNumber,holderName) VALUES ('fixture','0000000000000000','fixture')")
    conn.execute("INSERT INTO Setting VALUES ('pcposUsername','disabled-test')")
    names = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
    content = {}
    files = {}
    for i, name in enumerate(names, 1):
        q = conn.execute(f'SELECT * FROM "{name}"')
        cols = [c[0] for c in q.description]
        records = q.fetchall()
        content[name] = [dict(zip(cols, r)) for r in records]
        out = io.StringIO()
        csv.writer(out).writerows([cols, *records])
        files[f'csv/{i:02}-{name}.csv'] = out.getvalue().encode()
conn.close()
files["checkpoint.db"] = fixture.read_bytes()
files["checkpoint.json"] = json.dumps(content).encode()

def stage_export(name, extras, success):
    archive = root / (name + ".tar.gz")
    output = root / (name + "-stage.db")
    with tarfile.open(archive, "w:gz") as t:
        for path, body in {**files, **extras}.items():
            member = tarfile.TarInfo("checkpoint-backup/" + path)
            member.size = len(body)
            t.addfile(member, io.BytesIO(body))
    args = [sys.executable, "scripts/stage-export.py", archive, output]
    run = subprocess.run(args, capture_output=True)
    assert (run.returncode == 0) == success and output.exists() == success, run.stderr
    if success:
        with sqlite3.connect(output) as test:
            assert test.execute("SELECT active,cardNumber FROM BankCard").fetchone() == (0, "************0000")
            assert not test.execute("SELECT 1 FROM Setting WHERE key='pcposUsername'").fetchone()
            assert test.execute("SELECT COUNT(*) FROM JournalEntry WHERE action='opening'").fetchone()[0] == 1
        test.close()
        assert subprocess.run(args, capture_output=True).returncode != 0

stage_export("clean", {}, True)
stage_export("disagreement", {"checkpoint.json": json.dumps({**content, "Customer": []}).encode()}, False)
stage_export("traversal", {"../outside": b"invalid"}, False)
assert not (root/"outside").exists()
print("PASS multi-format export, credential isolation, duplicate destination, traversal and JSON mismatch")
