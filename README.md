# 波段雷達 Swing Radar

目前版本：1.3.1（變更內容見 [RELEASE_NOTES.md](RELEASE_NOTES.md)）

## 用途

給自己和朋友看的行情儀表板，涵蓋台股、美股與加密貨幣：

- 5／10／20／60／120／240 日均線、KD、RSI、MACD 與成交量
- 依固定規則替每檔標的評分，篩出波段候選，並附歷史回測
- 美股可依道瓊工業、S&P 500、那斯達克、費城半導體四大指數分開看
- 指數權值占比，以及族群、題材、集團股分類
- 銀行與券商的評級、目標價
- 中文與英文介面
- 每天自動更新

名單由規則算出，不是投資建議。回測目前無法證明這套規則有效，細節在「回測與說明」分頁。

## 使用方法

同一個頁面有兩種架設方式，內容與操作相同，各自每天更新：

| 架在哪裡 | 網址 | 誰看得到 |
| --- | --- | --- |
| Claude | <https://claude.ai/artifact/ESPAQpBqYyo9w9juAfQ9Wh> | 預設只有擁有者，要給朋友看請在頁面上自行開啟分享 |
| Google Firebase | `https://<專案 ID>.firebaseapp.com`，要先照下面的「架在 Google Firebase」設定 | 只有名單上的人，用 Google 帳號登入 |

| 分頁 | 內容 |
| --- | --- |
| 總覽 | 大盤狀態、分數最高的候選、最強與最弱類股、銀行最新評級 |
| 波段選股 | 全部標的，可依族群、題材、集團、型態篩選與排序 |
| 個股分析 | 線圖與技術指標、法人評級、參考價位、分數明細 |
| 族群與權值 | 權值占比圖、族群與集團的強弱 |
| 回測與說明 | 回測結果、評分規則、資料來源與限制 |

- 上方三張卡片切換市場。選美股時，下方多一排四大指數，點一個就只看它的成分股，再點「全部美股」回到全部。
- 語言會依瀏覽器與時區自動選擇，右上角可手動切換，之後會記住。
- 能開頁面的人，也能讀到背後的資料檔。

## 架在 Google Firebase

網頁、登入、名單和資料都放在你自己的 Google 專案，用免費的 Spark 方案，不需要信用卡。每天的更新由 GitHub 執行，不佔用電腦。

### 第一次設定，約 15 分鐘

建議用個人的 Google 帳號。公司帳號可能被管理員限制，也可能讓公司以外的朋友無法登入。Google 會要求帳號先開啟兩步驟驗證。

1. 到 <https://console.firebase.google.com/> 建立專案。名稱下方可以改專案 ID，它會出現在網址裡，之後不能改。Gemini 和 Google Analytics 都可以關掉。過程中如果出現連結付款帳戶或免費試用，請略過，連結後就不再是免費方案。
2. 在專案左側選單打開 **Authentication**，按「開始使用」，在「登入方式」選 **Google**，啟用後填公開名稱與支援電子郵件，再儲存。任何打開網站並開始登入的人都可能看到這兩項，不只名單上的朋友。
3. 在 Firebase 主控台右上角打開 **Cloud Shell**，貼上這一行，跳出視窗時按「授權」：

   ```bash
   cd ~; git -C swing-radar pull 2>/dev/null || git clone https://github.com/ChiaoHu0706/swing-radar; bash swing-radar/google/setup.sh
   ```

   它會建立資料庫（位置在台灣）、把你登記為擁有者、設定每日更新的權限，並發布網頁。最後會印出網址與兩個值。
4. 在 GitHub 儲存庫的 **Settings → Secrets and variables → Actions → Variables**，新增 `FIREBASE_PROJECT` 和 `FIREBASE_NUMBER`，填入上一步印出的值。它們不是密碼。
5. 在儲存庫的 **Actions → daily update → Run workflow** 執行一次，把第一批資料放進去，約 5 分鐘。之後每天自動執行。

### 邀請朋友

登入後按右上角的「帳號」，輸入對方的 Google 信箱就完成了，再把網址傳給對方。名單也在同一個地方移除。

- 只有擁有者看得到名單，也只有擁有者能增減。擁有者本身不能在頁面上移除，避免把自己鎖在外面。
- 信箱要和對方登入的 Google 帳號完全相同。Gmail 的 `john.doe` 和 `johndoe` 在這裡算不同的人。
- 在 LINE、Facebook 裡直接點開時，Google 可能不讓人登入。請對方改用 Chrome 或 Safari 開啟，頁面也會提示。
- 移除之後，對方就讀不到新資料，但已經打開的畫面不會消失。

### 每日更新

`.github/workflows/update.yml` 在每天 17:47（台北時間）執行，GitHub 忙碌時可能晚幾分鐘到幾十分鐘。它執行 `google/publish.py`，抓取與檢查用的程式和 Claude 版相同。某個市場沒有通過檢查，會在 9 分鐘後再試一次；還是不行就保留前一次的資料，GitHub 會寄信通知儲存庫擁有者。

只想測試抓資料而不寫入時，在 **Run workflow** 勾選「只測試抓資料，不寫入」。

### 改了程式之後

推送到 GitHub 後，`.github/workflows/test.yml` 會自動檢查存取規則、每日更新和設定程式。每日更新下一次就用新的程式。網頁和存取規則要再到 Cloud Shell 貼一次上面第 3 步那一行才會換新。

### 安全與限制

- **資料由資料庫的規則保護。** 任何人都能打開登入頁，也能用 Google 登入，但不在名單上就讀不到任何行情資料。規則在 `google/firestore.rules`。
- **不存任何密碼或金鑰。** GitHub 用自己的身分向 Google 換取一小時有效的通行證，而且只認這個儲存庫的 `main` 分支。能修改 `main` 的人，就等於能改資料與名單，所以不要隨便給別人寫入權限。
- **執行紀錄是公開的**，因為儲存庫是公開的。紀錄裡有專案 ID 與編號（因此也看得出網址）、筆數、日期和檢查訊息，沒有完整的行情資料，也沒有名單。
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

結果寫在 `data/summary.json`，每個市場有 `ok`、原因與警告。前一次的好資料留在 `data/last-good/`，來源漏掉某一天時會從那裡補；`data/splits.json` 記錄股票分割，用來換算分割前的目標價。這兩樣不要刪。只想抓其中幾個市場，加上 `-Only`，例如 `-Only us,ratings`（可用 `tw`、`us`、`crypto`、`ratings`）。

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

本機預覽，啟動後開 <http://localhost:18473/dev/preview.html> 看 Claude 版，開 <http://localhost:18473/app/?as=owner> 看 Firebase 版。Firebase 版在本機不會連到 Google，`as` 可以換成 `viewer`（受邀的人）或 `stranger`（不在名單上）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\dev\serve.ps1
```

把 `site/` 打包成發布用的格式，輸出到 `build/`：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\dev\build.ps1
```

## 架構（MVC）

頁面的檔案不能放在子資料夾，所以用檔名區分各層。

| 層 | 檔案 | 負責什麼 |
| --- | --- | --- |
| Model | `site/model-engine.js` | 均線、指標、評分、型態、回測的計算 |
| Model | `site/model-data.js` | 整理各市場資料，算出清單、族群與評級共識 |
| View | `site/index.html`、`site/style.css` | 版面、固定文字（中英文）、樣式 |
| View | `site/view-base.js` | 數字格式與共用元件 |
| View | `site/view-lists.js` | 表格、選單、評級區塊 |
| View | `site/view-charts.js` | 權值圖與線圖 |
| Controller | `site/controller.js` | 分頁、市場、篩選、語言的切換 |
| 共用 | `site/i18n.js` | 中英文對照 |

Firebase 版直接使用上面這些檔案，外面再加一層：

| 檔案 | 負責什麼 |
| --- | --- |
| `google/web/` | 登入頁、帳號與名單視窗、讀取資料；`backend.js` 是所有和 Google 有關的呼叫，`runtime.js` 代替 Claude 提供的執行環境 |
| `google/firestore.rules` | 誰可以讀、誰可以改 |
| `google/publish.py` | 每日更新，把資料寫進資料庫 |
| `google/setup.sh` | 第一次設定與重新發布 |
| `google/test_google.py`、`google/test_setup.sh` | 測試，由 GitHub 自動執行 |
| `firebase.json`、`google/assemble.sh` | 發布設定，以及把要發布的檔案收集到 `dist/` |

其他資料夾：`daily/` 是每日更新的全部檔案（`cloud.py` 負責雲端的流程，`market-update.ps1` 負責抓取與檢查，`task-prompt.md` 是排程指示的範本，另有分類表 `classes.json` 與指數成分股 `index-weights.json`），`dev/` 是預覽與打包工具，`data/` 是本機預覽用的資料，`docs/changes/` 是各版本的變更介紹。

常見修改：

- 改評分規則或停損停利倍數：`site/model-engine.js`
- 改文字：固定文字在 `site/index.html`，其餘在 `site/i18n.js`
- 改哪些機構算「主流銀行」：`site/model-data.js` 的 `BIG`
- 改四大指數的選單：`site/model-engine.js` 的 `INDEXES`

## 資料來源與限制

| 資料 | 來源 |
| --- | --- |
| 台股價格與權值 | 證交所、櫃買中心、Yahoo Finance |
| 美股價格 | Yahoo Finance |
| 四大指數成分股與權重 | ETF 持股：SPY（S&P 500）、DIA（道瓊工業）、QQQ（那斯達克 100）、SOXQ（費城半導體） |
| 加密貨幣 | Binance、CoinGecko |
| 評級與目標價 | Yahoo Finance |

- **台股個股的銀行評級很少。** 免費公開來源只提供台股的整體共識，不列機構名稱。只有同時在美國掛牌的公司（目前是台積電）查得到個別銀行的評級，而且目標價是美元計價的美國存託憑證價格。
- **加密貨幣沒有銀行評級。**
- **目標價常落後股價。** 急跌後差距會很大，不代表上漲空間。
- **那斯達克的點位和成分股不是同一個指數。** 點位是那斯達克綜合指數，成分股與權重用那斯達克 100，因為綜合指數有數千檔股票。
- **S&P 500 只涵蓋權重較大的約 170 檔**，合計約八成權重。其他三個指數涵蓋全部成分股。
- **日線不到 71 天的新上市標的不會出現**，因為無法評分。
- **只用收盤後的日線**，不是即時報價，也沒有還原除權息。
- **Yahoo Finance 的服務條款限制自動化存取。** 這裡每天只抓一次、供個人使用，但來源隨時可能擋掉或改格式。若要公開或商業使用，請改用有授權的資料。
- **Claude 版的雲端排程計入 Claude 方案的使用量**，每天一次。
- **Claude 版的儲存空間上限是 1 GiB。** 交易日約增加 7 MB，大約半年後需要清掉舊檔，用量超過八成時每日回報會提醒。清理時可請 Claude 刪除這個頁面的舊資料檔，但要保留 `datasets/tw`、`us`、`crypto`、`ratings` 的 `source.url` 指到的四個檔案，刪除後無法復原。
