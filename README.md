# 波段雷達 Swing Radar

目前版本：2.5.0（變更內容見 [RELEASE_NOTES.md](RELEASE_NOTES.md)）

## 用途

給自己和朋友看的行情儀表板，涵蓋台股、美股與加密貨幣：

- 5／10／20／60／120／240 日均線、KD、RSI、MACD 與成交量
- 依固定規則替每檔標的評分，篩出波段候選
- 美股可依道瓊工業、S&P 500、那斯達克、費城半導體四大指數分開看
- 指數權值占比，以及族群、題材、集團股分類
- 銀行與券商的評級、目標價
- 每日覆盤：今天的重點、總經、籌碼、行事曆與消息集中在一頁，並可一鍵複製成覆盤 prompt（Firebase 版）
- 自選股：可以填成本，顯示離停損與目標還有多遠，並列出上次看過之後的變化；可以用 Google 帳號在幾台裝置之間同步（Firebase 版）
- 今天的變化：新進候選、掉出候選與型態改變的個股（Firebase 版）
- 個股的三大法人買賣超與融資融券（台股）、除權息日與財報日、部位試算（Firebase 版）
- 候選成績：每天記下候選名單，滿 5、10、20 個交易日後和大盤比較（Firebase 版）
- 加密貨幣現價，台股與美股附 Yahoo 盤中報價連結（Firebase 版）
- 台股處置股警示（Firebase 版）
- Windows 桌面程式，畫面與資料和 Firebase 版相同
- 歷史回測與英文介面（Claude 版）
- 每天自動更新

兩個網站的功能不完全相同，見下面「使用方法」的分頁表。

名單由規則算出，不是投資建議。回測目前無法證明這套規則有效，細節在 Claude 版的「回測與說明」分頁。

## 使用方法

有兩個網站，行情與評分規則相同，介面不同，各自每天更新：

| 架在哪裡 | 網址 | 誰看得到 |
| --- | --- | --- |
| Google Firebase | `https://<專案 ID>.firebaseapp.com`，要先照下面的「架在 Google Firebase」設定 | 任何打開網址的人，不需要登入 |
| Claude | <https://claude.ai/artifact/ESPAQpBqYyo9w9juAfQ9Wh> | 預設只有擁有者，要給朋友看請在頁面上自行開啟分享 |

能開頁面的人，也能讀到背後的資料檔。

除了網站，也可以把 Firebase 版裝成 [Windows 桌面程式](#windows-桌面程式)。

### Firebase 版

| 分頁 | 內容 |
| --- | --- |
| 波段選股 | 大盤位置、今天的變化，以及全部標的，可依族群、題材、集團、型態篩選與排序。加密貨幣多了現價與 24 小時漲跌。點一檔看走勢圖、參考價位、除權息日與財報日、部位試算、個股籌碼（台股）、分數明細、法人評級、處置股警示與盤中報價連結 |
| 自選股 | 自己挑的標的，三個市場放在一起，附成本、損益、停損與目標參考；可以用 Google 帳號同步 |
| 族群權值 | 權值占比圖：面積是權值、顏色是當日漲跌，點族群名稱或「另外幾檔」會到「波段選股」列出那一類的個股。下方是族群、題材與集團的 20 日漲跌，點一列看成分股 |
| 每日覆盤 | 一鍵複製覆盤 prompt、今天的重點、三大市場與總經一覽、加密貨幣情緒、台股三大法人與期貨、行事曆與消息 |
| 候選成績 | 每天的候選名單滿 5、10、20 個交易日後的漲跌，和大盤比較 |

- 點一檔股票，右側會跳出預覽，不用離開清單。想看大一點，按預覽右上角的「看整頁」，或直接按「波段選股」清單右邊的「整頁」（手機上清單沒有這個按鈕，從預覽打開）。整頁有自己的網址，可以另開分頁或存成書籤，按「返回」或瀏覽器的上一頁會回到清單原來的位置。
- 要比較幾檔股票，在整頁的走勢圖按「＋ 比較」，輸入代號或名稱。圖會換成從同一天 0% 開始的漲跌幅，最多 4 檔，可以加上大盤，期間從 1 個月到 1 年。只能和同一個市場的個股比。比較的對象寫在網址裡，可以存成書籤。
- 上方三張卡片切換市場。選美股時，下方多一排四大指數，點一個就只看它的成分股。
- 只有中文。走勢圖只有收盤、月線與季線。深淺色跟著系統設定。

### 用「自選股」追蹤

只有 Firebase 版的網站有這個分頁。

1. 在「波段選股」的名稱左邊按 ☆ 加入，再按一次 ★ 移除。點開個股後也有同樣的按鈕。最多 100 檔，移除後可以馬上按「復原」。
2. 打開「自選股」分頁，填「你的成本」。留空也可以，會改用加入時的收盤計算。
3. 看「位置」欄：跌破停損、到達目標，或在兩者之間。

停損是成本往下 2 倍 ATR，目標是往上 4 倍，**加入時就固定**，不會跟著股價移動。個股明細上的停損與目標每天依最新收盤重算，所以兩邊的數字會不同。

打開網頁時，「波段選股」與「自選股」最上方會列出上次看過之後跌破停損、到達目標、型態改變或進入處置的個股，按「知道了」就收起來。這是每台裝置各自記的，只看收盤。頁面不會主動通知，要自己打開來看。

**不登入時**，清單與成本只存在這個瀏覽器，不會上傳，清除瀏覽資料時會一起消失。Safari 可能會清掉約 7 天沒有打開的網站的資料。同一個瀏覽器由幾個人共用時，看到的是同一份。

**想在手機和電腦看到同一份**，在「自選股」分頁按「用 Google 登入同步」：

- 第一次登入會把這台裝置上的清單併進帳號。同一檔兩邊都有時，用帳號裡的成本。
- 每個帳號的清單分開。看行情不需要登入。
- 離線時照常修改，連上後會自動送出。兩台裝置同時改也不會互相蓋掉。別台裝置的修改，最多隔 1 分鐘後回到頁面就會看到。
- 「登出」會收起帳號的清單，帳號裡的資料還在。「停止同步」會把清單移回這台裝置，並刪掉帳號裡的清單與成本。
- LINE、Facebook 等 App 內建的瀏覽器不能登入 Google，要改用 Chrome 或 Safari。

### 用「部位試算」算股數

只有 Firebase 版的網站有這個功能。點開個股，填這筆最多願意虧多少，會算出最多幾股、需要多少資金。進場與停損留空時，用最新收盤與停損參考。只是把數字相除，沒有計入手續費與稅，跳空時虧損可能更大，也不是買賣建議。

### 看「候選成績」

只有 Firebase 版的網站有這個分頁。每天更新後，把三個市場當天的候選名單與收盤記下來，之後不再改動，滿 5、10、20 個交易日就和大盤比較一次。紀錄從這個功能上線那天開始，不會往前補，因為事後重做的名單會用到今天的股票池。之後大跌或離開股票池的個股也算在內。沒有計入股利、手續費與稅。

### Windows 桌面程式

把 Firebase 版裝成電腦上的程式，有自己的視窗、圖示與開始功能表捷徑。五個分頁、個股整頁與計算方式都和網站相同，行情直接讀取同一個資料庫，所以要連上網路。

1. 取得安裝檔 `Swing-Radar-Setup-<版號>.exe`，產生的方法見下面的[打包桌面程式](#打包桌面程式)。需要 64 位元的 Windows 10 以上。
2. 按兩下安裝，不需要系統管理員權限，裝好會自動打開。安裝檔沒有購買數位簽章，從網路或通訊軟體收到的檔案，Windows 可能會顯示「已保護您的電腦」。確定檔案來源可信，再按「其他資訊 → 仍要執行」。
3. 要移除時，到 Windows 的「設定 → 應用程式」解除安裝「波段雷達」。自選股、成本、視窗大小與 Google 登入狀態會留在 `%APPDATA%\swing-radar-desktop`，不需要的話自己刪除。

和瀏覽器不同的地方：

- **自選股是分開的。** 沒有登入時，程式和網站各有一份清單。想看到同一份，兩邊都在「自選股」分頁用同一個 Google 帳號登入。
- **Google 登入會打開瀏覽器。** Google 不允許在程式的視窗裡登入，所以按「用 Google 登入同步」後，會用瀏覽器打開網站的登入頁。登入完成後，瀏覽器會問要不要開啟波段雷達，選「開啟」就會回到程式。
- 從選單或快捷鍵操作：上一頁 `Alt+←`、重新載入 `F5`、放大縮小 `Ctrl+=` 與 `Ctrl+-`、開新視窗 `Ctrl+N`、全螢幕 `F11`。
- **不會自動更新。** 網站改版後，行情資料照常更新，但畫面停在安裝時的版本，要重新打包並安裝。頁尾看得到版號。

### Claude 版

Claude 版的網頁要另外發布，目前（2027 年 1 月 1 日）是 1.2.0，`site/` 裡後來加的自選股與重新設計的權值占比圖還沒有放上去。

| 分頁 | 內容 |
| --- | --- |
| 總覽 | 大盤狀態、分數最高的候選、最強與最弱類股、銀行最新評級 |
| 波段選股 | 全部標的，可依族群、題材、集團、型態篩選與排序 |
| 個股分析 | K 線與技術指標、法人評級、參考價位、分數明細 |
| 族群與權值 | 權值占比圖、族群與集團的強弱 |
| 回測與說明 | 回測結果、評分規則、資料來源與限制 |

語言會依瀏覽器與時區自動選擇，右上角可手動切換，之後會記住。

### 產生覆盤 prompt

只有 Firebase 版的網站有這個功能，在「每日覆盤」分頁最上面的「寫今天的覆盤」。按「複製完整 prompt」，貼到 Claude 或其他 AI 就好。

想先調整時，按「時段、自填與預覽」：

1. 選時段：早報、台股收盤後或美股開盤前。預設依現在的台北時間選好。
2. 填「比特幣現貨 ETF 淨流入／流出」和「全網爆倉量」，欄位下方有查詢網站的連結。留空也可以，prompt 會請 AI 先查證，查不到就註明缺漏。填的內容只存在這個瀏覽器，隔天自動清空。
3. 想先看內容就按「先看全文」。

prompt 裡每個數字都附日期，抓不到的項目會寫「缺」；大型公司的財報日分不出是抓不到還是近期沒有，會請 AI 再確認。它的內容比頁面多，另外附上指數的月線、季線與 20 日高低、強弱族群、權值股與三個市場的相關係數。

## 架在 Google Firebase

網頁和資料都放在你自己的 Google 專案，用免費的 Spark 方案，不需要信用卡。網站不需要登入，任何打開網址的人都能看。每天的更新由 GitHub 執行，不佔用電腦。

### 第一次設定，約 15 分鐘

建議用個人的 Google 帳號。公司帳號可能被管理員限制。

1. 到 <https://console.firebase.google.com/> 建立專案。名稱下方可以改專案 ID，它會出現在網址裡，之後不能改。Gemini 和 Google Analytics 都可以關掉。過程中如果出現連結付款帳戶或免費試用，請略過，連結後就不再是免費方案。
2. 在 Firebase 主控台右上角打開 **Cloud Shell**，貼上這一行，跳出視窗時按「授權」：

   ```bash
   cd ~; git -C swing-radar pull 2>/dev/null || git clone https://github.com/ChiaoHu0706/swing-radar; bash swing-radar/google/setup.sh
   ```

   它會建立資料庫（位置在台灣）、設定每日更新的權限，並發布網頁。最後會印出網址與兩個值。
3. 在 GitHub 儲存庫的 **Settings → Secrets and variables → Actions → Variables**，新增 `FIREBASE_PROJECT` 和 `FIREBASE_NUMBER`，填入上一步印出的值。它們不是密碼。
4. 在儲存庫的 **Actions → daily update → Run workflow** 執行一次，把第一批資料放進去，約 5 分鐘。之後每天自動更新三次。

### 分享給朋友

把網址傳給朋友就好，對方不需要 Google 帳號，也不需要名單。

- **知道網址的人都看得到全部資料。** 網址沒有辦法收回；想換網址，就要另外建立一個專案。
- 適合給自己和少數朋友參考。如果資料不能讓外人看到，請用 Claude 版，或不要分享網址。

### 每日更新

每天更新三次，由 `.github/workflows/update.yml` 執行：

| 更新時間（台北） | 為什麼 |
| --- | --- |
| 05:20 之後 | 美股已收盤，寫早報用 |
| 16:20 之後 | 台股收盤價、三大法人與期貨資料通常已公布 |
| 17:40 之後 | 補齊較晚公布的台股資料 |

GitHub 的免費排程常常延後，2026 年 12 月下旬晚了 6 到 11 小時，所以不能只排三個時間。現在的做法是每小時的 47 分檢查一次（`google/due.sh`）：最近一個更新時間之後還沒有更新過，才真的抓資料，否則幾秒就結束。準時的話會在 05:47、16:47、17:47 更新；某次檢查延後或被略過，下一次檢查會補上。**GitHub 不保證時間**，仍然可能晚。在 **Actions** 頁面會看到每小時一筆紀錄，大多數只是檢查。

急著要新資料時，到 **Actions → daily update → Run workflow** 手動執行，手動執行一定會抓。要改時間，改 `google/due.sh` 的 `TIMES`。

它執行 `google/publish.py`，抓取與檢查用的程式和 Claude 版相同，另外多抓每日覆盤的資料（`macro`）。每日覆盤的資料（含處置股名單、個股籌碼、除權息與候選紀錄）分成 21 個部分，各自獨立：某個部分抓不到時，沿用它最近 7 天內的資料（候選紀錄沒辦法重抓，會一直保留）；超過 6 個部分抓不到，才算整份沒過。某個市場沒有通過檢查，會在 9 分鐘後再試一次；還是不行就保留前一次的資料，GitHub 會寄信通知儲存庫擁有者。

只想測試抓資料而不寫入時，在 **Run workflow** 勾選「只測試抓資料，不寫入」。

### 改了程式之後

推送到 GitHub 後，`.github/workflows/test.yml` 會自動檢查存取規則、每日更新、設定程式，並把網頁建置一次。每日更新下一次就用新的程式。網頁要另外發布，在電腦上用 Firebase CLI 執行下面這行（要先 `firebase login`，並安裝 Node.js 20 以上；Windows 請在 Git Bash 執行，因為發布前會跑 `google/assemble.sh`）：

```bash
firebase deploy --only hosting --project <專案 ID>
```

發布前會自動建置 `react/`。套件裝在系統的暫存資料夾，不會放進專案；第一次要多等幾分鐘，之後約半分鐘。

發布後想換回前一版，到 Firebase 主控台的 **Hosting**，在發布記錄（Release history）找到要的那一版，選「復原」（Rollback）。

沒有安裝 Firebase CLI，或改了存取規則時，到 Cloud Shell 再貼一次「第一次設定」第 2 步那一行，網頁和規則都會換新。

新版網頁需要新的資料時（例如 1.7.0 的處置股名單、2.2.0 的個股籌碼），先執行一次 daily update，再發布網頁。

自選股同步另外需要兩件事：

1. 在 Firebase 主控台的 **Authentication → Sign-in method** 開啟 **Google**。
2. 發布新的存取規則：`firebase deploy --only firestore,hosting --project <專案 ID>`。只發布網頁時，登入後會顯示「這個網站還沒有開放帳號同步」，清單留在原本的裝置。

### 安全與限制

- **任何人都能看。** 看行情不需要登入。資料庫的規則只允許讀取行情資料，以及登入的人讀寫自己的自選股，其他一律拒絕。規則在 `google/firestore.rules`。
- **登入同步會存個人資料。** 資料庫的 `watch/` 存每個人的清單、加入時的價格與成本，Firebase Authentication 存信箱。其他訪客讀不到，但能進 Firebase 主控台的人看得到。使用者按「停止同步」會刪掉清單與成本；剛登入不久時，登入紀錄也會一起刪除。
- **不存任何密碼或金鑰。** GitHub 用自己的身分向 Google 換取一小時有效的通行證，而且只認這個儲存庫的 `main` 分支。能修改 `main` 的人，就等於能改資料，所以不要隨便給別人寫入權限。
- **看現價時，瀏覽器會直接連到 Binance。** Binance 會看到訪客的 IP 位址，以及頁面在問哪些幣。不會傳送成本或其他自選股資料。連線許可寫在 `firebase.json` 的 `connect-src`。
- **執行紀錄是公開的**，因為儲存庫是公開的。紀錄裡有專案 ID 與編號（因此也看得出網址）、筆數、日期和檢查訊息，沒有完整的行情資料。
- **免費額度**：每打開一次頁面約傳 2 MB，每個月約可開 3,800 到 5,000 次；網頁檔案每天 360 MB。超過時會暫停服務，不會收費。
- **資料來源可能擋掉 GitHub 的機器。** Yahoo Finance 有時會拒絕資料中心的連線。被擋時頁面會停在上一次的資料，並顯示資料日期。
- GitHub 會停掉 60 天沒有動靜的公開儲存庫的排程，所以每日更新會每 40 天自動留一筆紀錄。萬一還是停了，到 **Actions → daily update** 按 **Enable workflow**。
- 要整個移除，在 Firebase 的「專案設定」最下方刪除專案。

## Claude 版的每日自動更新

頁面、資料和每天的更新都在雲端執行，不佔用任何人的電腦，電腦關機也會照常更新。

由 claude.ai 的雲端排程「波段雷達每日更新（雲端）」在每天約 17:50（台北時間）執行，管理頁面是 <https://claude.ai/code/routines/trig_01HZuQnwHsyCWAHFqzAvaFEH>，可在那裡看執行紀錄、立即執行、暫停或刪除。每次會開一台全新的雲端機器，步驟是：

1. 從頁面的資料庫取回程式（`updater/program`）、狀態（`updater/state`）與目前使用中的四份資料檔。程式的雜湊值要和排程指示裡寫的相同才會執行。
2. 安裝 PowerShell 7，執行 `market-update.ps1`，抓三個市場的日線、權值與評級，並檢查筆數、日期、缺漏的交易日和權值總和。
3. 只上傳通過檢查、而且內容有變的檔案，再把頁面的資料來源指過去。某個市場沒過，就保留它前一次的資料；個別股票的評級當天沒有回應，也沿用前一次的評級。
4. 把分類、指數成分股與股票分割紀錄存回 `updater/state`，給下一次用。分類超過 45 天會自動重建。

### 第一次要開放的網路

雲端環境預設只連得到套件庫，要由帳號擁有者開放下列網域，排程才抓得到資料：

1. 開啟上面的管理頁面，選 **Edit**，再點雲端環境（雲朵圖示）。
2. 把滑鼠移到 **Default** 那一列，點右側的設定圖示。
3. **Network access** 維持 **Limited**，在 **Allowed domains** 貼上下面 10 行，**Allow package managers** 保持勾選，然後儲存。

```text
www.twse.com.tw
openapi.twse.com.tw
www.tpex.org.tw
query1.finance.yahoo.com
fc.yahoo.com
tw.stock.yahoo.com
www.ssga.com
dng-api.invesco.com
data-api.binance.vision
api.coingecko.com
```

### 改了 `daily/` 之後

1. 執行下面這行，重新打包到 `build/cloud/`，並產生寫好雜湊值的排程指示 `prompt.txt`：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\dev\pack-cloud.ps1
```

2. 把 `program.json` 寫進 `updater/program`，把排程的指示換成 `prompt.txt` 的內容。兩者要一起換，否則雜湊值不符，排程會停下來並回報。有改到測試時，`tests.json` 也寫進 `updater/tests`。這些寫入可以直接請 Claude 做。`state.json` 只在第一次使用，之後由排程自己維護，不要覆蓋。

## 安裝與執行（開發用）

在自己的電腦上改程式時才需要這一段。需要 Windows PowerShell 5.1，不需要安裝其他東西。

從 GitHub 下載的版本不含行情資料與測試用的錄製資料，因為裡面是第三方網站的內容。第一次請先用這一行產生錄製資料 `daily/fixtures.json`，再照下一段抓一次行情：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\daily\test-engine.ps1 -Record
```

手動抓一次行情，約 2 分鐘：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\daily\market-update.ps1 -OutDir .\data
```

結果寫在 `data/summary.json`，每個市場有 `ok`、原因與警告。前一次的好資料留在 `data/last-good/`，來源漏掉某一天時會從那裡補；`data/splits.json` 記錄股票分割，用來換算分割前的目標價。這兩樣不要刪。只想抓其中幾個市場，加上 `-Only`，例如 `-Only us,ratings`（可用 `tw`、`us`、`crypto`、`ratings`、`macro`）。`macro` 是每日覆盤的資料，它的財報日需要 `data/` 裡已有台股與美股的清單。短時間內連續抓 `macro` 會被行事曆來源暫時拒絕，等幾分鐘再試。

改過抓取程式後，用這支測試重演常見的資料異常，全部顯示 `ok` 才算通過：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\daily\test-update.ps1 -Data .\data
```

確認 Windows PowerShell 5.1 與雲端的 PowerShell 7 算出相同結果。`fixtures.json` 有 14 組事先錄下的真實回應，另有 2 組數列檢查數字格式，在任一種環境執行都應全部顯示 `ok`：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\daily\test-engine.ps1
```

手動更新族群、題材與集團分類（雲端排程會自己做）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\daily\fetch-classes.ps1
```

本機預覽，啟動後可以開三個網址。行情都讀 `data/` 的檔案，不會連到 Google；加密貨幣現價會連到 Binance：

| 網址 | 畫面 |
| --- | --- |
| <http://localhost:18473/react/> | Firebase 版（React）。不需要安裝 Node.js，套件從 esm.sh 下載，所以要連網路 |
| <http://localhost:18473/app/> | Firebase 的舊介面（2.0.0 以前） |
| <http://localhost:18473/dev/preview.html> | Claude 版 |

前兩個加上 `?fail=market`（或 `us`、`macro`）可以看各種錯誤畫面，加上 `?empty` 看還沒有資料的畫面。登入用的是假帳號，清單只存在這個瀏覽器；其他測試用的選項寫在 `dev/react-stub.js` 與 `dev/google-backend.js` 開頭。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\dev\serve.ps1
```

把 `site/` 打包成發布用的格式，輸出到 `build/`：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\dev\build.ps1
```

## Firebase 版的介面（React）

用 Create React App、Ant Design、Redux Toolkit 與 axios 寫成，畫面與計算全部在 `react/src/index.js` 一個檔案，直接讀 Firebase 的資料庫。發布時由 `google/assemble.sh` 建置，專案 ID 由 Firebase CLI 帶入。

### 在自己的電腦上改介面

不想安裝 Node.js 時，用上面的 `/react/` 預覽，改完 `react/src/index.js` 重新整理就看得到。它不會檢查建置會不會成功，推送後由 GitHub 檢查：建置時 ESLint 的警告也算錯誤，例如沒有用到的變數。

要顯示正式的行情，或在自己的電腦上建置時，需要 Node.js 20 以上。套件約有 6 萬個小檔案。專案放在 OneDrive 這類同步資料夾時，先把 `react` 複製到別處再安裝，否則會全部同步上去。改好後，把 `src/index.js`（有改套件時連同 `package.json`、`yarn.lock`）複製回專案的 `react/`，因為比對和發布用的都是專案裡的檔案。

1. 建立 `react/.env.local`，填入你的 Firebase 專案 ID。這個檔案不會上傳到 GitHub，因為有了專案 ID 就知道網址：

   ```text
   REACT_APP_FIREBASE_PROJECT=<專案 ID>
   ```

2. 在 `react` 資料夾安裝套件，只有第一次需要：

   ```powershell
   npx.cmd yarn@1.22.22 install
   ```

3. 啟動，瀏覽器會打開 <http://localhost:3000>，顯示正式的行情：

   ```powershell
   npx.cmd yarn@1.22.22 start
   ```

### 改了計算規則之後

評分在 `site/model-engine.js`，自選股等計算在 `site/model-watch.js`，今天的變化、個股籌碼、部位試算與候選成績在 `site/model-stock.js`，覆盤 prompt 在 `site/model-review.js`，`react/src/index.js` 都另有一份，**兩邊要一起改**。在專案根目錄執行下面這行，它用固定的模擬資料比對兩邊的分數、型態與指標，自選股、處置股與現價的計算，帳號同步的規則，今天的變化等個股資料，以及覆盤 prompt 的全文，最後一行是 `ok` 才算一致。每次推送到 GitHub 也會自動執行：

```powershell
node react/compare.js
```

### 限制

- Create React App 已停止維護，舊套件的安全提醒不會再修。這些是建置用的工具，不會出現在發布的網頁裡，但之後要換成其他建置工具才能繼續更新。
- Ant Design 6 把 `List` 標為即將淘汰，主控台會有一行提醒，不影響使用。升到 7 版之前要先換掉。

## 打包桌面程式

`desktop/` 用 Electron 把 `react/` 建置的網頁包成 Windows 程式，所以改介面只要改 `react/src/index.js`，網站和程式會一起變。需要 Node.js 22.12 以上。在 Git Bash 執行：

```bash
GCLOUD_PROJECT=<專案 ID> bash desktop/build.sh
```

安裝檔在 `desktop/out/`，約 110 MB。第一次會從 npm 與 GitHub 下載 Electron 和打包工具。套件裝在系統的暫存資料夾，下載檔與打包工具另外留在 `%LOCALAPPDATA%\electron` 和 `%LOCALAPPDATA%\electron-builder`（約 180 MB），都不會放進專案，不再打包時可以刪除。

**安裝檔裡有專案 ID**，拿到的人就知道網站的網址，所以 `desktop/out/` 不會上傳到 GitHub。

改過 `desktop/` 或登入的程式後，先執行測試。它用模擬的網路跑真正的程式，不會碰到資料庫，最後一行是「全部通過」才算成功：

```bash
GCLOUD_PROJECT=demo-radar bash desktop/build.sh --stage
cd /tmp/swing-radar-desktop && node_modules/electron/dist/electron.exe test.js
```

每次推送到 GitHub，也會在 Windows 主機上自動打包、測試，再實際安裝、開啟與解除安裝一次（`desktop/test-installer.ps1`）。

登入的流程：程式產生一組一次性的金鑰，用瀏覽器打開網站的 `#app-login/<公鑰>`；使用者在那一頁登入 Google 後，網頁用公鑰加密 Google 給的通行碼，經由 `swing-radar://` 連結交還程式，程式解開後登入 Firebase。這一頁在網站上，所以改到登入時，網站也要重新發布。

## 架構（MVC）

這是 Claude 版的頁面。它的檔案不能放在子資料夾，所以用檔名區分各層。

| 層 | 檔案 | 負責什麼 |
| --- | --- | --- |
| Model | `site/model-engine.js` | 均線、指標、評分、型態、回測的計算 |
| Model | `site/model-data.js` | 整理各市場資料，算出清單、族群與評級共識 |
| Model | `site/model-review.js` | 每日覆盤的計算、行事曆與 prompt 內容（舊介面） |
| Model | `site/model-watch.js` | 自選股、處置股與現價的計算，以及同步時合併清單的規則 |
| Model | `site/model-stock.js` | 今天的變化、個股籌碼、除權息日與財報日、部位試算、候選成績 |
| View | `site/index.html`、`site/style.css` | 版面、固定文字（中英文）、樣式 |
| View | `site/view-base.js` | 數字格式與共用元件 |
| View | `site/view-lists.js` | 表格、選單、評級區塊 |
| View | `site/view-charts.js` | 權值圖與線圖 |
| View | `site/view-review.js` | 每日覆盤分頁（舊介面） |
| View | `site/view-watch.js` | 自選股分頁、變化提示、登入同步、星號、處置標記、現價與報價連結 |
| View | `site/view-stock.js` | 今天的變化、個股籌碼、日期、部位試算、候選成績 |
| Controller | `site/controller.js` | 分頁、市場、篩選、語言的切換，以及定時取得現價 |
| Controller | `site/controller-watch.js` | 自選股的儲存、變化提示與帳號同步 |
| 共用 | `site/i18n.js` | 中英文對照 |

Firebase 版：

| 檔案 | 負責什麼 |
| --- | --- |
| `react/` | 網站的介面，見上面的「Firebase 版的介面（React）」 |
| `google/web/` | 舊介面的外層，搭配 `site/` 使用，2.0.0 起不再發布，只供本機預覽 |
| `google/firestore.rules` | 誰可以讀、誰可以改 |
| `google/publish.py` | 每日更新，把資料寫進資料庫 |
| `google/due.sh` | 每天的更新時間，以及現在該不該更新 |
| `google/setup.sh` | 第一次設定與重新發布 |
| `google/test_google.py`、`google/test_setup.sh`、`google/test_due.sh` | 測試，由 GitHub 自動執行 |
| `firebase.json`、`google/assemble.sh` | 發布設定，以及把 `react/` 建置到 `dist/` |

桌面程式：

| 檔案 | 負責什麼 |
| --- | --- |
| `desktop/main.js` | 視窗、選單、讀取打包的網頁，以及打開瀏覽器登入 |
| `desktop/preload.js` | 開放給網頁的唯一一項功能：請瀏覽器登入 |
| `desktop/package.json`、`desktop/installer.nsh`、`desktop/icon.png` | 打包設定與圖示 |
| `desktop/build.sh` | 打包成安裝檔 |
| `desktop/test.js`、`desktop/test-installer.ps1` | 測試，由 GitHub 自動執行 |

其他資料夾：`daily/` 是每日更新的全部檔案（`cloud.py` 負責雲端的流程，`market-update.ps1` 負責抓取與檢查，`macro.ps1` 是其中每日覆盤的部分，`stocks.ps1` 是個股籌碼、除權息與候選紀錄，`task-prompt.md` 是排程指示的範本，另有分類表 `classes.json` 與指數成分股 `index-weights.json`），`dev/` 是預覽與打包工具，`data/` 是本機預覽用的資料，`docs/changes/` 是各版本的變更介紹。

常見修改：

- 改評分規則：`site/model-engine.js`、Firebase 版的 `react/src/index.js`，以及 `daily/stocks.ps1` 的 `SwingScore`（候選紀錄用，`test-update.ps1` 會提醒）；停損與目標是幾倍 ATR，前兩邊都是 `STOP` 與 `GOAL`
- 改自選股、處置股與現價的計算：`site/model-watch.js`，以及 Firebase 版的 `react/src/index.js`
- 改今天的變化、個股籌碼、除權息、部位試算與候選成績的計算：`site/model-stock.js`，以及 Firebase 版的 `react/src/index.js`
- 改 Firebase 版的畫面與文字：`react/src/index.js`。桌面程式用同一份，要重新打包才會更新
- 改桌面程式的視窗與選單：`desktop/main.js`
- 改 Claude 版的文字：固定文字在 `site/index.html`，其餘在 `site/i18n.js`
- 改覆盤的 prompt：`react/src/index.js` 的 `composeBrief`，以及舊介面 `site/model-review.js` 的 `brief`，兩邊的內容要相同。行事曆的事件名稱也是兩邊各有一份 `EVENTS`
- 改消息的關鍵字與行事曆收錄的數據：`daily/macro.ps1` 的 `$newsMacro`、`$newsTrade`、`$newsCoin`、`$watched`
- 改哪些機構算「主流銀行」：`site/model-data.js` 的 `BIG`
- 改四大指數的選單：`site/model-engine.js` 的 `INDEXES`，以及 Firebase 版 `react/src/index.js` 的 `INDEXES`

## 資料來源與限制

| 資料 | 來源 |
| --- | --- |
| 台股價格與權值 | 證交所、櫃買中心、Yahoo Finance |
| 美股價格 | Yahoo Finance |
| 四大指數成分股與權重 | ETF 持股：SPY（S&P 500）、DIA（道瓊工業）、QQQ（那斯達克 100）、SOXQ（費城半導體） |
| 加密貨幣 | Binance、CoinGecko |
| 加密貨幣現價 | Binance 現貨，瀏覽器直接取得，約每 15 秒一次 |
| 處置股 | 證交所、櫃買中心 |
| 個股的三大法人、融資融券（台股） | 證交所、櫃買中心 |
| 除權息日 | 證交所、櫃買中心、Yahoo Finance |
| 評級與目標價 | Yahoo Finance |
| 美債殖利率、美元指數、VIX、美元兌新台幣 | Yahoo Finance |
| 三大法人、成交值、櫃買指數 | 證交所、櫃買中心 |
| 臺股期貨未平倉 | 期貨交易所 |
| 加密貨幣市值、市占率、資金費率、類別 | CoinGecko |
| 恐懼與貪婪指數 | Alternative.me |
| 行事曆 | Forex Factory（經濟數據）、聯準會（FOMC）、Yahoo Finance（財報日） |
| 消息標題 | 鉅亨網、聯準會，只列標題與連結 |

- **比特幣現貨 ETF 淨流量與全網爆倉量沒有自動抓。** 公布這些數字的 Farside、SoSoValue、CoinGlass 不提供免費的自動存取，找到的其他免費來源和公布的數字對不起來，所以在[產生覆盤 prompt](#產生覆盤-prompt) 時手動填。
- **行事曆的經濟數據一次只有一週，也沒有公布結果。** 抓不到，或接下來兩天會跨到下一週時，覆盤 prompt 會註明並請 AI 查證。台指期與美股期權的結算日依固定規則推算，遇假日會提前或順延。
- **美股資料可能落後一個交易日。** 清晨的更新如果被 GitHub 延後，早上看到的還是前一個交易日。寫早報前先看頁面上的日期，需要時手動執行一次更新。
- **下午的台股資料可能還不完整。** 交易所的檔案還沒換成當天時，收盤價先用 Yahoo Finance 的，傍晚的更新再換成交易所的數字；籌碼與櫃買指數則先留在前一個交易日。
- **比特幣市占率的歷史從 1.5.0 上線後逐日累積**，剛開始看不到長期變化。網站的頁面只顯示目前的數字，變化寫在覆盤 prompt 裡。本機預覽的舊介面也會顯示變化，但只涵蓋在這台電腦上抓過資料的日子。
- **經濟數據行事曆只涵蓋本週**，來源不提供下週的檔案。
- **消息依標題關鍵字挑選**，可能漏掉重要新聞，也可能收進不重要的。
- **美元兌新台幣是國際報價**，和台北外匯市場的收盤略有差距。
- **台股個股的銀行評級很少。** 免費公開來源只提供台股的整體共識，不列機構名稱。只有同時在美國掛牌的公司（目前是台積電）查得到個別銀行的評級，而且目標價是美元計價的美國存託憑證價格。
- **加密貨幣沒有銀行評級。**
- **目標價常落後股價。** 急跌後差距會很大，不代表上漲空間。
- **那斯達克的點位和成分股不是同一個指數。** 點位是那斯達克綜合指數，成分股與權重用那斯達克 100，因為綜合指數有數千檔股票。
- **S&P 500 只涵蓋權重較大的約 170 檔**，合計約八成權重。其他三個指數涵蓋全部成分股。
- **日線不到 71 天的新上市標的不會出現**，因為無法評分。
- **分數、型態與線圖只用收盤後的日線**，沒有還原除權息。現價只供參考，不影響分數。
- **除息日的缺口會影響分數。** 行情沒有還原現金股利，除息後約 20 個交易日內月線仍受影響，分數可能偏低。個股明細會說明缺口有多大。
- **個股籌碼比收盤價晚公布**，下午更新時可能還停在前一個交易日，融資融券通常再晚一些。
- **台股與美股沒有盤中報價。** 把交易所的即時行情轉給別人看需要另外取得授權，所以改成連到 Yahoo。自選股的台股與美股用最新收盤比較，盤中碰到停損不會顯示。
- **加密貨幣現價用的是 Binance 的公開行情。** 官方文件說明這個網址提供公開行情、不需要金鑰，但沒有找到條款明確允許在公開網站上顯示。若要公開推廣或商業使用，請先向 Binance 確認。
- **處置股名單隨每日更新抓取。** 新的處置通常在傍晚以後公布，當晚可能還沒列入，請看頁面上的名單日期。注意股、全額交割股沒有標示。
- **Yahoo Finance 的服務條款限制自動化存取。** Firebase 版每天抓三次、Claude 版每天一次，供個人使用，但來源隨時可能擋掉或改格式。若要公開或商業使用，請改用有授權的資料。
- **Claude 版的雲端排程計入 Claude 方案的使用量**，每天一次。
- **Claude 版的儲存空間上限是 1 GiB。** 交易日約增加 7 MB，大約半年後需要清掉舊檔，用量超過八成時每日回報會提醒。清理時可請 Claude 刪除這個頁面的舊資料檔，但要保留 `datasets/tw`、`us`、`crypto`、`ratings` 的 `source.url` 指到的四個檔案，刪除後無法復原。
