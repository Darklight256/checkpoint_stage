"""Restore a consistent legacy SQLite snapshot into a NEW, private, offline copy."""
from pathlib import Path
import os, sqlite3, sys, secrets, subprocess
source, dest = [Path(p).resolve() for p in sys.argv[1:]]
os.umask(0o077)
if not source.is_file() or source==dest or dest.exists():
    sys.exit("Specify a source file and an unused destination")
db=sqlite3.connect(source.as_uri()+"?mode=ro",uri=True)
db.execute("PRAGMA trusted_schema=OFF")
if db.execute("PRAGMA integrity_check").fetchone()!=("ok",) or db.execute("PRAGMA foreign_key_check").fetchone():
    sys.exit("Source integrity check failed")
if db.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='trigger' OR name='JournalEntry'").fetchone()[0]:
    sys.exit("Unexpected triggers or already upgraded database. Review manually.")
dest.touch(mode=0o600,exist_ok=False)
copy=sqlite3.connect(dest)
db.backup(copy)
db.close()
copy.execute("PRAGMA trusted_schema=OFF")
# Remove credentials and live network configuration ONLY on this staging copy.
with copy:
    for name in ["MobileToken","CustomerSession","OtpCode"]:
        copy.execute('DELETE FROM "'+name+'"')
    copy.execute("DELETE FROM Setting WHERE lower(key) LIKE '%key%' OR lower(key) LIKE '%password%' OR lower(key) LIKE '%merchant%' OR lower(key) LIKE '%secret%'")
    for key,value in [('paymentProvider','"none"'),('reservationPaymentProvider','"none"'),('pcposEnabled','false'),('zibalEnabled','false')]:
        copy.execute("INSERT OR REPLACE INTO Setting(key,value) VALUES(?,?)",(key,value))
    for (uid,) in copy.execute("SELECT id FROM User").fetchall():
        copy.execute("UPDATE User SET passwordHash=? WHERE id=?",(secrets.token_hex(32),uid))
    for name in ["User","Customer","Session","Payment","Reservation","Expense"]:
        print(name,copy.execute('SELECT COUNT(*) FROM "'+name+'"').fetchone()[0])
copy.execute("VACUUM")
copy.executescript(Path("prisma/upgrades/200.sql").read_text())
copy.close()
subprocess.run(["node_modules/.bin/tsx","scripts/opening.ts","--commit"],env={**os.environ,"DATABASE_URL":"file:"+str(dest)},check=True)
