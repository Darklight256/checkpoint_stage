#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "$0")"
exec 8>install.lock
flock -n 8
site=/etc/nginx/sites-enabled/zz-checkpoint-v2-stage
[[ -s instance && $(cat instance) == "$(docker inspect -f '{{.Id}}' checkpoint-stage-v2)" ]] || exit 1
if [[ -f "$site" ]]; then
  [[ ! -L "$site" ]] || exit 1
  cmp -s "$site" stage-http.conf || cat stage-http.conf stage-tls.conf | cmp -s "$site" - || exit 1
  saved=$(mktemp "$PWD/disabled.XXXXXXXX")
  mv "$site" "$saved"
  if ! nginx -t || ! systemctl reload nginx; then
    mv "$saved" "$site"
    nginx -t && systemctl reload nginx
    exit 1
  fi
fi
docker stop "$(cat instance)"
echo 'نسخه آزمایشی متوقف شد. داده‌ها، رمزها و گواهی حفظ شدند.'
