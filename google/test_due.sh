#!/usr/bin/env bash
# 用假的 curl 檢查 google/due.sh 什麼時候會說要更新，不會碰到 Google
set -euo pipefail
cd "$(dirname "$0")/.."
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir "$T/bin"; export T PATH="$T/bin:$PATH" FIREBASE_PROJECT=demo-radar
cat >"$T/bin/curl" <<'STUB'
#!/usr/bin/env bash
[ ! -e "$T/down" ] || exit 22
cat "$T/reply"
STUB
chmod +x "$T/bin/curl"
failed=0
# 說明、現在（台北時間）、各份資料的寫入時間（台北時間，可以有好幾個）、應該的答案
try() {
  local what=$1 now=$2 stored=$3 want=$4 got s
  { echo '{"documents":['; for s in $stored; do echo "{\"createTime\": \"2026-01-01T00:00:00Z\", \"updateTime\": \"$(date -u -d "${s/_/ }+08:00" +%Y-%m-%dT%H:%M:%S).123456Z\"},"; done; echo ']}'; } >"$T/reply"
  got=$(NOW=$(date -d "$now+08:00" +%s) bash google/due.sh 2>/dev/null)
  if [ "$got" = "run=$want" ]; then echo "ok    $what"; else echo "FAIL  $what: $got"; failed=$((failed + 1)); fi
}

try '清晨美股收盤後要更新'               '2027-01-05 05:47' '2027-01-04_18:00' true
try '清晨的時間還沒到'                   '2027-01-05 04:47' '2027-01-04_18:00' false
try '清晨更新過就不再抓'                 '2027-01-05 06:47' '2027-01-05_05:49' false
try '清晨的檢查晚了四小時，仍然補上'     '2027-01-05 09:47' '2027-01-04_18:00' true
try '下午台股資料公布後要更新'           '2027-01-05 16:47' '2027-01-05_05:49' true
try '傍晚再補一次'                       '2027-01-05 17:47' '2027-01-05_16:49' true
try '傍晚更新過，晚上不再抓'             '2027-01-05 23:47' '2027-01-05_17:49' false
try '半夜仍然看得出前一天傍晚沒有更新'   '2027-01-06 00:47' '2027-01-05_16:49' true
try '跨年的半夜'                         '2027-01-01 00:47' '2026-12-31_17:49' false
try '看最新的一份，沒有變的舊資料不算'   '2027-01-05 06:47' '2027-01-05_05:49 2027-01-01_01:34' false
try '資料庫是空的'                       '2027-01-05 06:47' '' true
touch "$T/down"
try '讀不到資料庫時照常更新'             '2027-01-05 06:47' '2027-01-05_05:49' true
rm "$T/down"

# 模擬一整天每小時檢查一次：抓的次數要等於更新時間的個數
stored='2027-01-04_18:00'; runs=''
for h in $(seq -w 0 23); do
  { echo "\"updateTime\": \"$(date -u -d "${stored/_/ }+08:00" +%Y-%m-%dT%H:%M:%SZ)\""; } >"$T/reply"
  if [ "$(NOW=$(date -d "2027-01-05 $h:47+08:00" +%s) bash google/due.sh 2>/dev/null)" = run=true ]; then runs="$runs $h:47"; stored="2027-01-05_$h:49"; fi
done
if [ "$runs" = ' 05:47 16:47 17:47' ]; then echo 'ok    一天剛好抓三次'; else echo "FAIL  一天抓的時間：$runs"; failed=$((failed + 1)); fi

echo "$failed failed"
[ "$failed" = 0 ]
