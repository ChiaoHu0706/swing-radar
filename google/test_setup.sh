#!/usr/bin/env bash
# 用假的 gcloud、curl、npx 跑一遍 google/setup.sh，不會碰到 Google。需要 python3
set -euo pipefail
cd "$(dirname "$0")/.."
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir "$T/bin"; export T PATH="$T/bin:$PATH"
failed=0
check() { if eval "$2"; then echo "ok    $1"; else echo "FAIL  $1"; failed=$((failed + 1)); fi; }

# 記下每個呼叫。「有沒有」的查詢看 $T/have 裡有沒有同名的檔案，建立之後就有
cat >"$T/bin/gcloud" <<'EOF'
#!/usr/bin/env bash
echo "gcloud $*" >>"$T/calls"
have() { [ -e "$T/have/$1" ] || { echo NOT_FOUND >&2; exit 1; }; }
case "$*" in
  'config get-value project') echo demo-radar ;;
  'config get-value account') echo 'Some.One@Example.com' ;;
  'auth print-access-token') echo token ;;
  'projects describe'*) echo 123456 ;;
  'firestore databases describe'*) have db; echo asia-east1 ;;
  'firestore databases create'*) if [ -e "$T/no-db" ]; then echo 'billing required' >&2; exit 1; fi; touch "$T/have/db" ;;
  'iam service-accounts describe'*) have account ;;
  'iam service-accounts create'*) touch "$T/have/account" ;;
  'iam workload-identity-pools describe'*) have pool ;;
  'iam workload-identity-pools create'*) touch "$T/have/pool" ;;
  'iam workload-identity-pools providers describe'*) have provider ;;
  'iam workload-identity-pools providers create-oidc'*) touch "$T/have/provider" ;;
esac
EOF
cat >"$T/bin/curl" <<'EOF'
#!/usr/bin/env python3
import os, sys, pathlib, json
t, a = pathlib.Path(os.environ['T']), sys.argv[1:]
url = next(x for x in a if x.startswith('https://'))
method = a[a.index('-X') + 1] if '-X' in a else 'GET'
body = a[a.index('--data') + 1] if '--data' in a else ''
if body: json.loads(body)
with open(t / 'calls', 'a') as f: f.write('curl %s %s %s\n' % (method, url, body))
site = t / 'have' / 'site'
code, out = 200, {}
if url.endswith('init.json'): out = {'projectId': 'demo-radar', 'apiKey': 'k', 'authDomain': 'demo-radar.firebaseapp.com'}
elif url.endswith('/sites'): out = {'sites': [{'name': 'projects/demo-radar/sites/' + site.read_text(), 'type': 'DEFAULT_SITE'}]} if site.exists() else {}
elif '?siteId=' in url:
    name = url.split('=')[1]
    if name == 'demo-radar' and (t / 'taken').exists(): code, out = 409, {'error': 'taken'}
    else: site.write_text(name)
elif 'defaultSupportedIdpConfigs' in url: code, out = (200, {'enabled': True}) if (t / 'have' / 'login').exists() else (404, {})
print(json.dumps(out, indent=1) + ('\n%d' % code if '-w' in a else ''), end='')
EOF
cat >"$T/bin/npx" <<'EOF'
#!/usr/bin/env bash
echo "npx $*" >>"$T/calls"
case "$*" in
  *apps:list*) [ -e "$T/have/app" ] && echo '{"status":"success","result":[{"appId":"1:2:web:3"}]}' || echo '{"status":"success","result":[]}' ;;
  *apps:create*) touch "$T/have/app"; echo '{"status":"success","result":{"appId":"1:2:web:3"}}' ;;
esac
EOF
printf '#!/usr/bin/env bash\n' >"$T/bin/sleep"
chmod +x "$T"/bin/*
run() { : >"$T/calls"; code=0; bash google/setup.sh >"$T/out" 2>&1 || code=$?; }
fresh() { rm -rf "$T/have" "$T/taken" "$T/no-db"; mkdir "$T/have"; }
said() { grep -qF -- "$1" "$T/out"; }
called() { grep -qF -- "$1" "$T/calls"; }

fresh; run
check '全新的專案可以走完' '[ $code = 0 ] && said 完成 && said "https://demo-radar.firebaseapp.com" && said FIREBASE_NUMBER=123456'
check '資料庫建在台灣' 'called "databases create --database=(default) --location=asia-east1 --edition=standard"'
check '擁有者是小寫的信箱' 'called "documents/members/some.one@example.com" && called "\"stringValue\": \"owner\""'
check '只認一個儲存庫的 main 分支' 'called "assertion.repository_id == '"'1511089487'"' && assertion.repository_owner_id == '"'110645993'"' && assertion.ref == '"'refs/heads/main'"' && assertion.event_name in"'
check '寫入帳號只有資料庫的權限' '[ "$(grep -c "projects add-iam-policy-binding" "$T/calls")" = 1 ] && called "--role=roles/datastore.user"'
check '最後才發布' 'grep npx "$T/calls" | tail -n 1 | grep -qF "deploy --only firestore,hosting --project demo-radar --non-interactive"'
check '沒打開 Google 登入會提醒' 'said "還差一步"'
touch "$T/have/login"; run
check '再執行一次不會重複建立' '[ $code = 0 ] && ! grep -Eq "databases create|service-accounts create|pools create|create-oidc|apps:create|siteId=" "$T/calls" && called "providers update-oidc radar"'
check '已打開 Google 登入就不提醒' '! said "還差一步"'
fresh; touch "$T/taken"; run
check '名稱被用走時換一個網址，並說出真正的網址' '[ $code = 0 ] && grep -Eq "網址：https://demo-radar-[0-9a-f]{4}\.firebaseapp\.com" "$T/out"'
fresh; touch "$T/no-db"; run
check '資料庫建不起來時停下並說明' '[ $code != 0 ] && said "billing required" && said "建立資料庫" && ! called "npx"'
if [ $failed != 0 ]; then cat "$T/out"; fi
echo "$failed failed"
[ $failed = 0 ]
