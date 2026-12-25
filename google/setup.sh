#!/usr/bin/env bash
# 把波段雷達架到你自己的 Firebase 專案。在 Firebase 主控台右上角開 Cloud Shell，貼上 README 的那一行就會執行。
# 可以重複執行：已經有的會沿用；程式更新後要重新發布，也是再執行一次。
# 不會開啟付費功能，也不會連結信用卡。做的事：
#   1 啟用需要的服務  2 建立資料庫（台灣）  3 建立網站位置與登入設定  4 把你登記為擁有者
#   5 讓 GitHub 上的每日更新可以寫入資料（不用密碼或金鑰）  6 發布網頁與存取規則
# E：函式裡面出錯也要說明停在哪裡
set -Eeuo pipefail
cd "$(dirname "$0")/.."

# 每日更新在哪個 GitHub 儲存庫執行。用自己的副本時三個都要改，編號在 https://api.github.com/repos/<帳號>/<名稱> 的 id 和 owner.id
REPO=ChiaoHu0706/swing-radar
REPO_ID=1511089487
OWNER_ID=110645993
LOCATION=asia-east1
TOOLS=firebase-tools@16.0.1

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
stop() { printf '\n\033[31m停在這裡：%s\033[0m\n' "$*" >&2; trap - ERR; exit 1; }
trap 'stop "第 $LINENO 行沒有成功。前面做好的都保留著，可以再執行一次；還是不行就把最後幾行貼給 Claude。"' ERR

PROJECT="${1:-${GOOGLE_CLOUD_PROJECT:-$(gcloud config get-value project 2>/dev/null || true)}}"
[ -n "$PROJECT" ] && [ "$PROJECT" != '(unset)' ] || stop '不知道是哪個專案。請從 Firebase 主控台裡面打開 Cloud Shell，或在指令最後加上專案 ID。'
OWNER="$(gcloud config get-value account 2>/dev/null | tr '[:upper:]' '[:lower:]')"
[[ "$OWNER" == *@* ]] || stop '讀不到你的 Google 帳號。請在跳出的視窗按「授權」後再執行一次。'
NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
say "專案 $PROJECT"

# 呼叫 Google 的服務：api 方法 網址 [內容]，回覆留在 $REPLY_BODY，狀態碼留在 $REPLY_CODE
api() {
  local out
  out="$(curl -sS -X "$1" "$2" -H "Authorization: Bearer $(gcloud auth print-access-token)" -H "x-goog-user-project: $PROJECT" -H 'Content-Type: application/json' ${3:+--data "$3"} -w $'\n%{http_code}')"
  REPLY_CODE="${out##*$'\n'}"; REPLY_BODY="${out%$'\n'*}"
}
# 從 JSON 取值：pick '運算式'，d 是內容
pick() { python3 -c 'import json,sys; d=json.load(sys.stdin); v=eval(sys.argv[1]); print("" if v is None else v)' "$1"; }
# 剛建立的東西要等一下才找得到
again() { local i; for i in 1 2 3 4 5 6; do if "$@" >/dev/null 2>/tmp/radar-error; then return 0; fi; sleep 10; done; cat /tmp/radar-error >&2; return 1; }

say '1/6 啟用服務'
gcloud services enable firebase.googleapis.com firestore.googleapis.com firebaserules.googleapis.com firebasehosting.googleapis.com identitytoolkit.googleapis.com \
  iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com serviceusage.googleapis.com --project="$PROJECT" --quiet

say '2/6 資料庫'
if ! gcloud firestore databases describe --database='(default)' --project="$PROJECT" >/dev/null 2>&1; then
  again gcloud firestore databases create --database='(default)' --location="$LOCATION" --edition=standard --type=firestore-native --project="$PROJECT" --quiet \
    || stop "Google 不讓指令建立資料庫。請到 Firebase 主控台的 Firestore 按「建立資料庫」，選 Standard、(default)、$LOCATION、正式版模式，再執行一次。"
fi
gcloud firestore databases describe --database='(default)' --project="$PROJECT" --format='value(locationId)'

say '3/6 網站位置與登入設定'
HOSTING=https://firebasehosting.googleapis.com/v1beta1/projects/$PROJECT/sites
find_site() {
  api GET "$HOSTING"
  [ "$REPLY_CODE" = 200 ] || return 1
  SITE="$(pick 'next((s["name"].split("/")[-1] for s in sorted(d.get("sites", []), key=lambda s: s.get("type") != "DEFAULT_SITE")), "")' <<<"$REPLY_BODY")"
}
find_site || stop "讀不到網站清單（$REPLY_CODE）：$REPLY_BODY"
if [ -z "$SITE" ]; then
  api POST "$HOSTING?siteId=$PROJECT" '{}'
  [ "$REPLY_CODE" = 200 ] || api POST "$HOSTING?siteId=${PROJECT:0:24}-$(printf '%04x' $RANDOM)" '{}'
  [ "$REPLY_CODE" = 200 ] || stop "網站位置沒有建立成功（$REPLY_CODE）：$REPLY_BODY"
  find_site
fi
firebase() { npx --yes "$TOOLS" "$@" --project "$PROJECT" --non-interactive; }
OUT="$(firebase apps:list WEB --json)" || stop "讀不到網頁應用程式：$OUT"
APP="$(pick 'next((a["appId"] for a in d["result"]), "")' <<<"$OUT")" || stop "讀不到網頁應用程式：$OUT"
if [ -z "$APP" ]; then
  OUT="$(firebase apps:create WEB swing-radar --json)" || stop "沒有建立網頁應用程式：$OUT"
  APP="$(pick 'd["result"]["appId"]' <<<"$OUT")" || stop "沒有建立網頁應用程式：$OUT"
fi
api PATCH "$HOSTING/$SITE?updateMask=appId" "{\"appId\":\"$APP\"}"
[ "$REPLY_CODE" = 200 ] || stop "網站和登入設定沒有連起來（$REPLY_CODE）：$REPLY_BODY"
echo "$SITE.firebaseapp.com"

say '4/6 擁有者'
DOCS=projects/$PROJECT/databases/'(default)'/documents
api POST "https://firestore.googleapis.com/v1/$DOCS:commit" "$(python3 -c 'import json,sys; print(json.dumps({"writes": [{"update": {"name": sys.argv[1] + "/members/" + sys.argv[2], "fields": {"role": {"stringValue": "owner"}}}, "updateTransforms": [{"fieldPath": "added", "setToServerValue": "REQUEST_TIME"}]}]}))' "$DOCS" "$OWNER")"
[ "$REPLY_CODE" = 200 ] || stop "沒有登記成功（$REPLY_CODE）：$REPLY_BODY"
echo "$OWNER"

say '5/6 每日更新的寫入權限'
WRITER=radar-updater@$PROJECT.iam.gserviceaccount.com
POOL=(--project="$PROJECT" --location=global)
gcloud iam service-accounts describe "$WRITER" --project="$PROJECT" >/dev/null 2>&1 || gcloud iam service-accounts create radar-updater --project="$PROJECT" --display-name='swing-radar daily update'
gcloud iam workload-identity-pools describe github "${POOL[@]}" >/dev/null 2>&1 || gcloud iam workload-identity-pools create github "${POOL[@]}" --display-name=GitHub
# 只認這一個儲存庫、main 分支、每日排程或手動執行
PROVIDER=(radar "${POOL[@]}" --workload-identity-pool=github --issuer-uri=https://token.actions.githubusercontent.com
  --attribute-mapping='google.subject=assertion.sub,attribute.repository_id=assertion.repository_id'
  --attribute-condition="assertion.repository_id == '$REPO_ID' && assertion.repository_owner_id == '$OWNER_ID' && assertion.ref == 'refs/heads/main' && assertion.event_name in ['schedule', 'workflow_dispatch']")
if gcloud iam workload-identity-pools providers describe radar "${POOL[@]}" --workload-identity-pool=github >/dev/null 2>&1; then
  gcloud iam workload-identity-pools providers update-oidc "${PROVIDER[@]}"
else
  again gcloud iam workload-identity-pools providers create-oidc "${PROVIDER[@]}"
fi
again gcloud iam service-accounts add-iam-policy-binding "$WRITER" --project="$PROJECT" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github/attribute.repository_id/$REPO_ID"
again gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$WRITER" --role=roles/datastore.user --condition=None
echo "GitHub $REPO"

say '6/6 發布網頁與存取規則'
firebase deploy --only firestore,hosting
SEEN=''
for i in 1 2 3 4 5 6; do
  SEEN="$(curl -sS "https://$SITE.firebaseapp.com/__/firebase/init.json" | pick 'd["projectId"] if d.get("apiKey") and d.get("authDomain") else ""' 2>/dev/null || true)"
  [ -n "$SEEN" ] && break
  sleep 10
done
[ "$SEEN" = "$PROJECT" ] || stop '網頁發布了，但登入設定還讀不到。請過幾分鐘再執行一次。'

api GET "https://identitytoolkit.googleapis.com/admin/v2/projects/$PROJECT/defaultSupportedIdpConfigs/google.com"
if [ "$REPLY_CODE" != 200 ] || [ "$(pick 'd.get("enabled")' <<<"$REPLY_BODY")" != True ]; then
  say '還差一步：到 Firebase 主控台的 Authentication →「登入方式」，把 Google 打開並儲存。'
fi
say '完成'
echo "網址：https://$SITE.firebaseapp.com"
echo "每日更新要用的兩個值（不是密碼），請貼給 Claude："
echo "  FIREBASE_PROJECT=$PROJECT"
echo "  FIREBASE_NUMBER=$NUMBER"
