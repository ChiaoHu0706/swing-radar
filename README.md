# 波段雷達 Swing Radar

目前版本：1.2.0（變更內容見 [RELEASE_NOTES.md](RELEASE_NOTES.md)）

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

頁面網址：<https://claude.ai/artifact/ESPAQpBqYyo9w9juAfQ9Wh>

| 分頁 | 內容 |
| --- | --- |
| 總覽 | 大盤狀態、分數最高的候選、最強與最弱類股、銀行最新評級 |
| 波段選股 | 全部標的，可依族群、題材、集團、型態篩選與排序 |
| 個股分析 | 線圖與技術指標、法人評級、參考價位、分數明細 |
| 族群與權值 | 權值占比圖、族群與集團的強弱 |
| 回測與說明 | 回測結果、評分規則、資料來源與限制 |

- 上方三張卡片切換市場。選美股時，下方多一排四大指數，點一個就只看它的成分股，再點「全部美股」回到全部。
- 語言會依瀏覽器與時區自動選擇，右上角可手動切換，之後會記住。
- 頁面預設只有擁有者能開。要給朋友看，請在頁面上自行開啟分享；能開頁面的人也能讀到背後的資料檔。

## 每日自動更新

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

本機預覽，啟動後開 <http://localhost:18473/dev/preview.html>：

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
- **雲端排程計入 Claude 方案的使用量**，每天一次。
- **儲存空間上限是 1 GiB。** 交易日約增加 7 MB，大約半年後需要清掉舊檔，用量超過八成時每日回報會提醒。清理時可請 Claude 刪除這個頁面的舊資料檔，但要保留 `datasets/tw`、`us`、`crypto`、`ratings` 的 `source.url` 指到的四個檔案，刪除後無法復原。
