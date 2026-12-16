#!/bin/bash
set -euo pipefail
umask 077
export TZ=Asia/Tehran NODE_ENV=test CHECKPOINT_V2=1 CHECKPOINT_SANDBOX=1
dir=$(mktemp -d "${TMPDIR:-/tmp}/checkpoint-XXXXXXXX")
export DATABASE_URL="file:$dir/before.db"
git show 1b3f887:prisma/schema.prisma > "$dir/base.prisma" || sed '/^model JournalEntry {/,$d' prisma/schema.prisma > "$dir/base.prisma"
touch "$dir/before.db"
node_modules/.bin/prisma db push --schema "$dir/base.prisma" --skip-generate
python3 - "$dir" <<'PY'
from pathlib import Path
import sqlite3,sys,shutil
path=Path(sys.argv[1])
db=sqlite3.connect(path/'before.db')
db.execute("INSERT INTO Customer(id,fullName,walletBalance) VALUES('legacy','آزمایش',57000)")
db.execute("INSERT INTO Setting VALUES('reservationEnabled','true')")
db.execute("INSERT INTO Setting VALUES('kavenegarApiKey','disabled-test')")
db.commit()
db.close()
shutil.copyfile(path/'before.db',path/'backup.db')
PY
python3 scripts/stage-backup.py "$dir/backup.db" "$dir/qa.db"
python3 scripts/verify-backup.py "$dir"
export DATABASE_URL="file:$dir/qa.db"
node_modules/.bin/tsx scripts/opening.ts --commit
node_modules/.bin/tsx scripts/acceptance.ts
CHECKPOINT_V2=0 node_modules/.bin/tsx scripts/selfcheck-reservations.ts
node_modules/.bin/tsx mobile/scripts/verify-sync-drain.ts
cp "$dir/backup.db" "$dir/restored.db"
cmp "$dir/before.db" "$dir/restored.db"
echo "Restore byte comparison passed. QA database: $dir/qa.db"
