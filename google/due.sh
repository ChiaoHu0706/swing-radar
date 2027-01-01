#!/usr/bin/env bash
# 現在該不該更新。最近一個更新時間（台北時間）之後還沒有存過資料，就印出 run=true，否則 run=false。
# GitHub 的排程常常晚好幾個小時，所以 update.yml 每小時都來問一次，真正抓資料的次數不會超過 TIMES 的個數。
#   FIREBASE_PROJECT=<專案 ID> bash google/due.sh
set -euo pipefail

# 美股收盤後（夏令 04:00、冬令 05:00 收盤）、台股收盤價與法人資料公布後、傍晚補齊晚公布的資料。期貨隔天清晨才公布，等下一個 16:20
TIMES='05:20 16:20 17:40'

now=${NOW:-$(date +%s)}
midnight=$(( (now + 28800) / 86400 * 86400 - 28800 ))
due=0
for t in $TIMES; do
  at=$(( midnight + 10#${t%:*} * 3600 + 10#${t#*:} * 60 ))
  if [ "$at" -gt "$now" ]; then at=$(( at - 86400 )); fi
  if [ "$at" -gt "$due" ]; then due=$at; fi
done

# 行情資料本來就公開，這裡只讀每份資料的寫入時間。讀不到就照常更新
url="https://firestore.googleapis.com/v1/projects/$FIREBASE_PROJECT/databases/(default)/documents/market?pageSize=100&mask.fieldPaths=asOf"
last=$(curl -fsS -g --retry 3 --max-time 30 "$url" | grep -o '"updateTime": *"[^"]*"' | cut -d'"' -f4 | sort | tail -1) || last=''
stored=0
if [ -n "$last" ]; then stored=$(date -d "$last" +%s) || stored=0; fi

show() { TZ=UTC-8 date -d "@$1" '+%m/%d %H:%M'; }
echo "due since $(show "$due"), last stored $(if [ "$stored" -gt 0 ]; then show "$stored"; else echo unknown; fi) (Taipei)" >&2
if [ "$stored" -lt "$due" ]; then echo 'run=true'; else echo 'run=false'; fi
