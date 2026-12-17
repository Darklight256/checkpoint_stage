#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd -- "$(dirname -- "$0")"
base=$PWD
fail(){ printf 'خطا — %s\n' "$*" >&2; exit 1; }
[[ $(uname -m) == x86_64 ]] || fail 'این بسته مخصوص سرور لینوکسی x86_64 است.'
for t in docker openssl curl sha256sum ss flock python3; do command -v "$t" >/dev/null || fail "ابزار لازم نصب نیست — $t"; done
exec 8>install.lock
flock -n 8 || fail 'نصب دیگری در حال اجراست.'
sha256sum -c SHA256SUMS
image=checkpoint-review:29316f5
expected=sha256:3721275df134e84e3279507aeeddca728195aab0e2a896e05266c4e6fa27dd9e
name=checkpoint-stage-v2
docker info >/dev/null
if docker container inspect "$name" >/dev/null 2>&1; then
  [[ -s instance && $(cat instance) == "$(docker inspect -f '{{.Id}}' "$name")" ]] || fail 'نام کانتینر قبلاً استفاده شده است.'
  [[ $(docker inspect -f '{{.Image}}' "$name") == "$expected" ]] || fail 'شناسه نسخه تغییر کرده است.'
  [[ $(docker inspect -f '{{.State.Running}}' "$name") == true ]] || docker start "$name"
else
  [[ ! -e instance ]] || fail 'کانتینر قبلی موجود نیست. برای حفاظت از داده‌ها نصب مجدد متوقف شد.'
  [[ -z $(ss -H -ltn 'sport = :3338') ]] || fail 'پورت ۳۳۳۸ اشغال است.'
  if ! docker image inspect "$image" >/dev/null 2>&1; then
    docker image load --input image.tar.xz
  fi
  [[ $(docker image inspect -f '{{.Id}}' "$image") == "$expected" ]] || fail 'شناسه تصویر مطابقت ندارد.'
  if [[ ! -s volume ]]; then
    scratch=$(mktemp -d "$base/.init.XXXXXXXX")
    trap 'if [[ -f "$scratch/review.db" ]]; then unlink "$scratch/review.db"; fi; rmdir "$scratch" || true' EXIT
    python3 snapshot.py "$scratch/review.db"
    dbhash=$(sha256sum "$scratch/review.db" | cut -d' ' -f1)
    vol=checkpoint-stage-$(openssl rand -hex 10)
    docker volume create --label ir.chkpnt.purpose=stage-29316f5 "$vol" >/dev/null
    openssl rand -hex 16 > manager.pass
    openssl rand -hex 16 > gate.pass
    printf 'SESSION_SECRET=%s\n' "$(openssl rand -hex 32)" > private.env
    { tr -d '\n' <manager.pass; cat "$scratch/review.db"; } | docker run --rm -i --network none \
       --read-only --user 0:0 --cap-drop ALL --cap-add CHOWN --security-opt no-new-privileges \
       -v "$vol:/review" --entrypoint node "$image" --disable-warning=ExperimentalWarning -e "$(cat prepare.cjs)" "$dbhash"
    printf '%s\n' "$vol" > volume
  fi
  vol=$(cat volume)
  [[ $vol =~ ^checkpoint-stage-[0-9a-f]{20}$ ]] || fail 'فضای داده معتبر نیست.'
  [[ $(docker volume inspect -f '{{index .Labels "ir.chkpnt.purpose"}}' "$vol") == stage-29316f5 ]] || fail 'فضای داده پیدا نشد.'
  docker create --name "$name" --label ir.chkpnt.purpose=stage-29316f5 \
    --init --restart unless-stopped --user 1000:1000 --read-only --cap-drop ALL \
    --security-opt no-new-privileges --pids-limit 180 --memory=768m \
    --tmpfs /tmp:rw,noexec,nosuid,size=32m --tmpfs /app/.next/cache:rw,nosuid,size=48m,uid=1000,gid=1000 \
    --log-opt max-size=5m --log-opt max-file=2 --env-file "$base/private.env" \
    --mount "type=volume,source=$vol,target=/review" -p 127.0.0.1:3338:3000 "$image" >instance.new
  mv instance.new instance
  docker start "$name"
fi
[[ $(docker port "$name" 3000/tcp) == 127.0.0.1:3338 ]] || fail 'نگاشت پورت نیاز به بررسی دارد.'
check_login(){ curl --noproxy '*' -fsS --max-time 5 http://127.0.0.1:3338/login 2>/dev/null | grep 'name="username"' >/dev/null; }
for i in {1..35}; do if check_login; then break; fi; sleep 1; done
check_login || fail 'آزمون ورود ناموفق بود. وضعیت کانتینر آزمایش را بررسی کنید.'
echo 'نسخه دوم روی پورت داخلی ۳۳۳۸ آماده است.'
if [[ ${1:-} == --local-only ]]; then exit 0; fi
bash domain.sh
