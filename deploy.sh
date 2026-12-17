#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "$0")/kit"
[[ $EUID -eq 0 ]] || { echo 'نصب برای حساب ریشه سرور طراحی شده است.'; exit 1; }
target=/root/chkpnt-stage-29316f5
sha256sum --check SHA256SUMS
if [[ ! -e $target && ! -L $target ]]; then
  mkdir -m 700 "$target"
  cp 200.sql source-schema.json snapshot.py prepare.cjs image.tar.xz install.sh stop.sh domain.sh stage-{http,tls}.conf SHA256SUMS "$target/"
fi
[[ -d $target && ! -L $target && $(stat -c '%u:%a' "$target") == 0:700 ]] && cmp -s SHA256SUMS "$target/SHA256SUMS" || {
  echo 'پوشهٔ مقصد متعلق به نسخه دیگری است. نصب بدون تغییر آن متوقف شد.'
  exit 1
}
exec bash "$target/install.sh" "$@"
