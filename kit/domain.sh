#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "$0")"
host=stage.chkpnt.ir
site=/etc/nginx/sites-enabled/zz-checkpoint-v2-stage
auth=/etc/nginx/checkpoint-review.htpasswd
web=/var/www/checkpoint-review-acme
cert=/etc/letsencrypt/live/$host
fail(){ echo "اتصال دامنه متوقف شد — $*" >&2; exit 1; }
[[ $EUID -eq 0 && -s gate.pass && -s instance ]] || fail 'از دستور نصب با حساب ریشه استفاده کنید.'
[[ -d /etc/nginx/sites-enabled && ! -L "$site" && ! -L "$auth" ]] || fail 'مسیر تنظیمات نیاز به بررسی دارد.'
ips=$(getent ahostsv4 "$host" | awk '{print $1}' | sort -u) || fail 'رکورد دامنه پیدا نشد.'
[[ $ips == 185.213.165.219 ]] || fail 'نشانی دامنه با سرور مورد انتظار مطابقت ندارد.'
nginx -t
if ! nginx -T 2>/dev/null | awk -v file="$site:" '
/^# configuration file / {skip=($4==file)}
!skip {sub(/#.*/,""); print}
' | tr '\n' ' ' | awk '{
  s=tolower($0)
  gsub(/["\047]/,"",s)
  if (s ~ /(^|[;{}])[[:space:]]*server_name[^;{}]*stage[.]chkpnt[.]ir([[:space:];]|$)/) exit 1
}'; then
  fail 'بررسی تنظیمات موفق نبود یا برای زیردامنه از قبل تنظیم وجود دارد. هیچ فایل موجودی بازنویسی نشد.'
fi
cat stage-http.conf stage-tls.conf > stage-full.conf
if [[ -e "$site" ]]; then
  cmp -s stage-http.conf "$site" || cmp -s stage-full.conf "$site" || fail 'تنظیمات زیردامنه متفاوت است.'
fi
if [[ -e "$auth" ]]; then
  [[ -f gate.hash ]] && cmp -s gate.hash "$auth" || fail 'فایل دسترسی با نصب فعلی یکی نیست.'
else
  printf 'stage:%s\n' "$(openssl passwd -apr1 -stdin <gate.pass)" > gate.hash
  grep -q '^stage:\$apr1\$' gate.hash || fail 'ساخت رمز محافظ ناموفق بود.'
  install -m 640 -o root -g www-data gate.hash "$auth"
fi
apply_site(){
 local previous=none
 if [[ -f "$site" ]]; then
   if cmp -s "$1" "$site"; then return; fi
   previous=stage-http.conf
 fi
 install -m 644 "$1" "$site"
 if ! nginx -t || ! systemctl reload nginx; then
   if [[ $previous == none ]]; then mv "$site" "$PWD/rejected.conf"; else install -m 644 "$previous" "$site"; fi
   nginx -t && systemctl reload nginx || true
   fail 'تغییر تنظیمات آزمایشی برگشت داده شد.'
 fi
}
if [[ ! -s "$cert/fullchain.pem" || ! -s "$cert/privkey.pem" ]]; then
  if ! command -v certbot >/dev/null; then
    echo 'برای دریافت گواهی، نصب بستهٔ certbot اوبونتو لازم است. برای نصب آن y را وارد کنید.'
    read -r reply
    [[ $reply == y ]] || fail 'صدور گواهی انجام نشد.'
    apt-get update
    apt-get install --no-install-recommends certbot
  fi
  [[ ! -L "$web" ]] || fail 'مسیر گواهی نیاز به بررسی دارد.'
  if [[ ! -e "$web" ]]; then install -d -m 755 "$web"; fi
  [[ -d "$web" ]] || fail 'پوشهٔ گواهی در دسترس نیست.'
  [[ -f "$site" ]] || apply_site stage-http.conf
  for dir in "$web/.well-known" "$web/.well-known/acme-challenge"; do
    [[ ! -L "$dir" ]] || fail 'مسیر تأیید گواهی نیاز به بررسی دارد.'
    [[ -d "$dir" ]] || install -d -m 755 "$dir"
  done
  certbot certonly --webroot -w "$web" --cert-name "$host" -d "$host" --keep-until-expiring \
    --deploy-hook 'nginx -t && systemctl reload nginx'
fi
openssl x509 -in "$cert/fullchain.pem" -noout -checkend 0 >/dev/null || fail 'گواهی معتبر نیست.'
openssl x509 -in "$cert/fullchain.pem" -noout -checkhost "$host" | grep -F 'does match certificate' >/dev/null || fail 'گواهی متعلق به این دامنه نیست.'
apply_site stage-full.conf
probe(){ curl --noproxy '*' --resolve "$host:443:127.0.0.1" --max-time 6 -sS -o /dev/null -w '%{http_code}' "$@" "https://$host/login"; }
for i in {1..10}; do if [[ $(probe 2>/dev/null || true) == 401 ]]; then break; fi; sleep 1; done
[[ $(probe) == 401 ]] || fail 'محافظ دامنه تأیید نشد.'
[[ $(printf 'user = "stage:%s"\n' "$(cat gate.pass)" | probe -K -) == 200 ]] || fail 'بررسی صفحه ورود موفق نبود.'
echo 'گواهی، محافظ خصوصی و صفحهٔ ورود روی سرور بررسی شدند.'
echo 'https://stage.chkpnt.ir/login'
echo 'برای نمایش رمزها در محیط خصوصی خودتان دستور زیر را اجرا کنید. خروجی را به اشتراک نگذارید.'
echo 'cat /root/chkpnt-stage-29316f5/gate.pass /root/chkpnt-stage-29316f5/manager.pass'
