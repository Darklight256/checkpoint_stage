"""Read a Checkpoint SQLite database through SSH without creating files on the server.

Provide a verified SSH host and the exact database path. Uses system host-key
verification and agent/prompt authentication. Never put passwords in arguments.
"""
import argparse
import os
import shlex
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("host")
parser.add_argument("database", type=Path)
parser.add_argument("directory", type=Path)
parser.add_argument("--port", type=int, default=22)
args = parser.parse_args()
if not args.database.is_absolute() or args.host.startswith("-") or not 1 <= args.port <= 65535:
    sys.exit("Invalid path, host or port")
os.umask(0o077)
# Consistent snapshot, including committed WAL pages. Does not use cat or copy a live DB.
export = """
import sqlite3, sys
from pathlib import Path
src=sqlite3.connect(Path(sys.argv[1]).as_uri()+'?mode=ro', uri=True)
src.execute('PRAGMA trusted_schema=OFF')
src.execute('PRAGMA query_only=ON')
src.execute('SELECT id,walletBalance FROM Customer LIMIT 0')
src.execute('SELECT id,depositApplied FROM Invoice LIMIT 0')
snapshot=sqlite3.connect(':memory:')
src.backup(snapshot)
src.close()
sys.stdout.buffer.write(snapshot.serialize())
"""
args.directory.mkdir(mode=0o700,parents=True,exist_ok=False)
# The raw snapshot contains private data even before staging. Keep it outside Git.
with tempfile.TemporaryDirectory(dir=args.directory) as tmp:
    path=Path(tmp)/"source.db"
    with path.open("xb") as out:
        subprocess.run(["ssh","-T","-o","StrictHostKeyChecking=yes","-o","ConnectTimeout=15",
                        "-p",str(args.port),args.host,
                        shlex.join(["python3","-c",export,str(args.database)])],stdout=out,check=True)
    subprocess.run([sys.executable,"scripts/stage-backup.py",path,args.directory/"staged.db"],check=True)
