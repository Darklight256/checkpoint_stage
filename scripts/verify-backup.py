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
