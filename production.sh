#!/usr/bin/env bash
# Run as a transient service so a dropped SSH connection cannot interrupt cutover.
set -euo pipefail
umask 077
cd -- "$(dirname -- "$0")"
[[ $EUID -eq 0 ]] || { echo 'این فرمان برای ریشهٔ سرور اصلی است.'; exit 1; }
action=${1:-apply}
case "$action" in
  status|backup|check) exec /usr/bin/python3 -u publish.py "$action" ;;
  apply|rollback) ;;
  *) echo 'فرمان پشتیبانی نمی‌شود.'; exit 1 ;;
esac
unit="chkpnt-release-$(date +%s)-$$"
echo "گزارش عملیات — journalctl -u $unit --no-pager -o cat"
rc=0
systemd-run --unit="$unit" --wait --collect --service-type=exec --property=UMask=0077 \
  --working-directory="$PWD" /usr/bin/python3 -u "$PWD/publish.py" "$action" || rc=$?
journalctl -u "$unit" --no-pager -o cat --quiet -n 35 || true
exit "$rc"
