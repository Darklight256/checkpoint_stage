#!/usr/bin/env bash
# Rotate only the Termius stage installed by this branch. No secrets in command arguments.
set +x
set -euo pipefail
umask 077
fail(){ echo "توقف — $*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || fail 'این فرمان برای ریشهٔ سرور نصب آزمایش است.'
cd /root/chkpnt-stage-29316f5
exec 8>install.lock
flock -n 8 || fail 'نصب دیگری در حال اجراست.'
auth=/etc/nginx/checkpoint-review.htpasswd
name=checkpoint-stage-v2
id=$(cat instance)
volume=$(cat volume)
[[ $id =~ ^[0-9a-f]{64}$ && $volume =~ ^checkpoint-stage-[0-9a-f]{20}$ ]] || fail 'مشخصات نصب معتبر نیست.'
[[ $(docker inspect -f '{{.Id}}' "$name") == "$id" ]] || fail 'کانتینر نصب اولیه پیدا نشد.'
[[ $(docker inspect -f '{{index .Config.Labels "ir.chkpnt.purpose"}}' "$id") == stage-29316f5 ]] || fail 'برچسب نسخه آزمایشی معتبر نیست.'
[[ $(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/review"}}{{.Name}}{{end}}{{end}}' "$id") == "$volume" ]] || fail 'فضای دادهٔ آزمایش تغییر کرده است.'
[[ -f $auth && ! -L $auth ]] || fail 'محافظ دامنه پیدا نشد.'
cmp -s "$auth" gate.hash || cmp -s "$auth" gate.hash.next || fail 'فایل محافظ به این نصب تعلق ندارد.'
# Resume a pending change if an earlier run was interrupted before committing both files.
if [[ ! -s gate.hash.next ]]; then
  openssl rand -hex 16 > gate.pass.next
  openssl rand -hex 16 > manager.pass.next
  hash=$(openssl passwd -apr1 -stdin <gate.pass.next)
  printf 'stage:%s\n' "$hash" > gate.hash.tmp
  mv gate.hash.tmp gate.hash.next
fi
grep -qxE '[a-f0-9]{32}' gate.pass.next && grep -qxE '[a-f0-9]{32}' manager.pass.next || fail 'فایل موقت نیاز به بررسی دارد.'
grep -q '^stage:\$apr1\$' gate.hash.next || fail 'رمز محافظ معتبر نیست.'
# Nginx reads htpasswd on request. Only replace this installation's password file.
tmp=$(mktemp "$auth.XXXXXXXX")
install -m 640 -o root -g www-data gate.hash.next "$tmp"
mv -fT "$tmp" "$auth"
docker exec -i "$id" node --disable-warning=ExperimentalWarning -e '
const fs = require("node:fs"), c = require("node:crypto"), assert = require("node:assert/strict")
const {DatabaseSync} = require("node:sqlite")
assert.equal(process.env.CHECKPOINT_SANDBOX,"1")
assert.equal(process.env.DATABASE_URL,"file:/review/checkpoint.db")
const pass = fs.readFileSync(0,"utf8").trim()
assert.match(pass,/^[a-f0-9]{32}$/)
const salt = c.randomBytes(16).toString("hex")
const hash = salt+":"+c.scryptSync(pass,salt,64).toString("hex")
const file = "/review/checkpoint.db"
assert.ok(fs.statSync(file).isFile())
const db = new DatabaseSync(file)
db.exec("PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=10000; BEGIN IMMEDIATE")
try {
  const user = db.prepare("SELECT id FROM User WHERE username=? AND role=? AND active=1").get("local-review","manager")
  assert.ok(user)
  assert.equal(db.prepare("UPDATE User SET passwordHash=? WHERE id=?").run(hash,user.id).changes,1)
  db.prepare("UPDATE MobileToken SET revokedAt=? WHERE userId=? AND revokedAt IS NULL").run(Date.now(),user.id)
  assert.equal(db.prepare("SELECT passwordHash FROM User WHERE id=?").get(user.id).passwordHash,hash)
  db.exec("COMMIT")
} catch (err) {
  db.exec("ROLLBACK")
  throw err
} finally {db.close()}
' < manager.pass.next
for file in gate.pass manager.pass; do
  install -m 600 "$file.next" "$file.tmp"
  mv -fT "$file.tmp" "$file"
done
mv -fT gate.hash.next gate.hash
unlink gate.pass.next
unlink manager.pass.next
echo 'هر دو رمز عوض شدند و نشست‌های مدیر آزمایش باطل شدند.'
probe(){ curl --noproxy '*' --resolve stage.chkpnt.ir:443:127.0.0.1 --max-time 10 -sS -o /dev/null -w '%{http_code}' "$@" https://stage.chkpnt.ir/login; }
[[ $(probe) == 401 ]] || fail 'پاسخ محافظ نیاز به بررسی دارد.'
[[ $(printf 'user = "stage:%s"\n' "$(cat gate.pass)" | probe -K -) == 200 ]] || fail 'ورود از محافظ تأیید نشد.'
echo 'محافظ سایت تأیید شد. رمزها را فقط در نشست خصوصی خودتان ببینید.'
