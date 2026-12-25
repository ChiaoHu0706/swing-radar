// 語言：固定文字的中英文都寫在 index.html；這裡只管「由資料決定的文字」的英文對照
// 查不到對照時顯示原文，所以新出現的族群或集團不會變成空白
window.App = {model: {}, view: {}, controller: {}};
(() => {
  const pairs = {
    // 型態與評分條件
    帶量突破: 'Volume breakout', 拉回月線: 'Pullback to 20-day', 多頭續強: 'Uptrend intact', 低檔轉強: 'Early turn', 無明確型態: 'No clear setup', 過熱: 'Overheated', 空頭走勢: 'Downtrend',
    '收盤站上月線（20 日）': 'Close above the 20-day average', '5 日 > 10 日 > 20 日線': '5-day > 10-day > 20-day average', '月線在季線（60 日）之上': '20-day above the 60-day average', 月線上揚: '20-day average rising', 季線上揚: '60-day average rising',
    'RSI 落在 50 到 70': 'RSI between 50 and 70', 'MACD 柱狀為正': 'MACD histogram positive', 'DIF 在零軸之上': 'DIF above zero', 'K 值在 D 值之上': 'K above D', '5 日均量大於 20 日均量': '5-day volume above 20-day', '20 日內上漲量大於下跌量': 'Up volume beats down volume over 20 days',
    '近 20 日贏過基準': 'Beats the benchmark over 20 days', '近 60 日贏過基準': 'Beats the benchmark over 60 days', '高於月線超過 3 倍 ATR 或 RSI 超過 80': 'Over 3 ATR above the 20-day, or RSI above 80',
    // 台股產業
    水泥: 'Cement', 食品: 'Food', 塑膠: 'Plastics', 紡織纖維: 'Textiles', 電機機械: 'Electric machinery', 電器電纜: 'Electrical & cable', 玻璃陶瓷: 'Glass & ceramics', 造紙: 'Paper', 鋼鐵: 'Steel', 橡膠: 'Rubber', 汽車: 'Autos', 建材營造: 'Building & construction', 航運: 'Shipping & airlines', 觀光餐旅: 'Tourism & hospitality', 金融保險: 'Financials & insurance', 貿易百貨: 'Trading & department stores', 其他: 'Other', 化學: 'Chemicals', 生技醫療: 'Biotech & medical', 油電燃氣: 'Oil, gas & electricity', 半導體: 'Semiconductors', 電腦及週邊: 'Computers & peripherals', 光電: 'Optoelectronics', 通信網路: 'Communications', 電子零組件: 'Electronic components', 電子通路: 'Electronics distribution', 資訊服務: 'IT services', 其他電子: 'Other electronics', 文化創意: 'Cultural & creative', 農業科技: 'Agritech', 綠能環保: 'Green energy', 數位雲端: 'Digital & cloud', 運動休閒: 'Sports & leisure', 居家生活: 'Home & living', 未分類: 'Unclassified',
    // 電子細產業
    設備或廠務工程: 'Equipment & fab engineering', 電子設備買賣: 'Electronics equipment trading', 其他零組件: 'Other components', 'PC/NB/平板': 'PC, notebook & tablet', 其他電子或零件: 'Other electronics & parts', 組裝代工: 'Contract assembly', IC生產製造: 'IC manufacturing', 其他光電: 'Other optoelectronics', '3C賣場': 'Electronics retail', 主機板: 'Motherboards', 消費電子或電器: 'Consumer electronics & appliances', 其他電腦週邊: 'Other PC peripherals', 手機相關: 'Mobile phones', '網站經營/電商': 'Web & e-commerce', 電子組件買賣: 'Component trading', 軟體設計: 'Software', 系統整合: 'System integration', 網通設備組件: 'Networking equipment', 電腦週邊配件: 'PC accessories', 遊戲軟體: 'Games', IC設計服務: 'IC design services', IC設計: 'IC design', IC封測: 'IC packaging & testing', 光電設備: 'Optoelectronic equipment', 電信服務: 'Telecom services', LED: 'LED', 太陽能: 'Solar', PCB: 'PCB', 機殼: 'Casings', 電子連接相關: 'Connectors', 面板業: 'Display panels', 其他網通: 'Other networking', 電池或電源: 'Batteries & power', 光學元件或組裝: 'Optical components', 被動元件: 'Passive components', 工業電腦: 'Industrial PCs', 安全監控: 'Security & surveillance',
    // 題材
    AI人工智慧: 'AI', Tesla: 'Tesla', iPhone: 'iPhone', 雲伺服器: 'Cloud servers', 台積電: 'TSMC', 無人機: 'Drones', 'Mini LED': 'Mini LED', '矽智財(IP)': 'Silicon IP', 國防自主: 'Indigenous defense', '風力發電/離岸風電': 'Wind power', 功率半導體: 'Power semiconductors', '5G': '5G', 半導體設備: 'Semiconductor equipment', 低軌衛星: 'LEO satellites', '機器人/智慧機械': 'Robotics & smart machinery', '電動車/油電車': 'EV & hybrid', '航空/航太': 'Aviation & aerospace', 智慧醫療: 'Smart healthcare',
    // 集團
    中纖: 'China Man-Made Fiber', 潤泰: 'Ruentex', 長榮: 'Evergreen', 華碩: 'ASUS', 中鼎: 'CTCI', 正隆: 'Cheng Loong', 鴻海: 'Foxconn', 新光: 'Shin Kong', 友訊: 'D-Link', 和碩: 'Pegatron', 統一: 'Uni-President', 三商行: 'Mercuries', 台南幫: 'Tainan Group', 中華電信: 'Chunghwa Telecom', 永豐餘: 'YFY', 中環: 'CMC Magnetics', 華立: 'Wah Lee', 燦坤: 'Tsann Kuen', 華新: 'Walsin', 東洋: 'TTY Biopharm', 國巨: 'Yageo', 能率: 'ABICO', 聯華: 'Lien Hwa', 仰德: 'Shihlin Electric group', 南訊: 'Loop Telecom group', 志超: 'Taiwan PCB Techvest', 大億: 'Ta Yih', 立益: 'Lily Textile', 凌陽: 'Sunplus', 中天生技: 'Microbio', 正崴: 'Foxlink', '遠東/亞東': 'Far Eastern', 裕隆: 'Yulon', 英業達: 'Inventec', 光寶: 'Lite-On', 聲寶: 'Sampo', 金仁寶: 'New Kinpo', 旺旺: 'Want Want', 大同: 'Tatung', 元大: 'Yuanta', 億光: 'Everlight', 富邦: 'Fubon', 研華: 'Advantech', 力麗: 'Lealea', 宏碁: 'Acer', 廣達: 'Quanta', 中信: 'CTBC', 台聚: 'USI', 中鋼: 'China Steel', 義聯: 'E United', 緯創: 'Wistron', 台塑: 'Formosa Plastics', 藍天: 'Clevo', 錸德: 'Ritek', 日月光: 'ASE', 明碁友達: 'BenQ & AUO', 威盛: 'VIA', 聯發科: 'MediaTek', 國碩: 'Gigastorage', 遠雄: 'Farglory', 聯電: 'UMC', 國產: 'Goldsun', 東元: 'TECO', 台泥: 'TCC',
    // 美股
    資訊科技: 'Technology', 金融: 'Financials', 醫療保健: 'Health care', 非必需消費: 'Consumer discretionary', 必需消費: 'Consumer staples', 通訊服務: 'Communication services', 工業: 'Industrials', 能源: 'Energy', 公用事業: 'Utilities', 房地產: 'Real estate', 原物料: 'Materials',
    大型製藥: 'Major pharma', 學名藥: 'Specialty & generic drugs', 航太國防: 'Aerospace & defense', 基礎軟體: 'Infrastructure software', 電腦硬體: 'Computer hardware', 大型銀行: 'Diversified banks', 應用軟體: 'Application software', 信用卡與支付: 'Credit cards & payments', 資本市場: 'Capital markets', 醫療器材: 'Medical devices', 電信: 'Telecom', 工業機械: 'Industrial machinery', 電力: 'Electric utilities', 獨立發電: 'Independent power', 煉油: 'Refining', 綜合油氣: 'Integrated oil & gas', 油氣探勘: 'Oil & gas exploration', 油氣運輸: 'Oil & gas midstream', 生技: 'Biotech', 網路平台: 'Internet platforms', 通訊設備: 'Communication equipment', 交易所與金融數據: 'Exchanges & financial data', 區域銀行: 'Regional banks', 餐飲: 'Restaurants', 產險: 'Property & casualty insurance', 綜合保險: 'Diversified insurance', 保險經紀: 'Insurance brokers', 飲料: 'Beverages', 居家修繕零售: 'Home improvement retail', 量販: 'Discount stores', 檢測與研究: 'Diagnostics & research', 娛樂: 'Entertainment', 重型機械: 'Heavy machinery', 消費電子: 'Consumer electronics', 旅遊: 'Travel', 工業不動產: 'Industrial REITs', 特殊不動產: 'Specialty REITs', 醫療不動產: 'Healthcare REITs', 醫藥通路: 'Medical distribution', 健康保險: 'Health insurance', 工程營建: 'Engineering & construction', 黃金: 'Gold', 銅: 'Copper', 綜合企業: 'Conglomerates', 電商: 'E-commerce', 家用品: 'Household products', 鐵路: 'Railroads', 資產管理: 'Asset management', 特用化學: 'Specialty chemicals', 廣告科技: 'Ad tech', 菸草: 'Tobacco', 服飾零售: 'Apparel retail', 醫療儀器與耗材: 'Medical instruments & supplies', 電力設備: 'Electrical equipment', 鞋類: 'Footwear', 房貸: 'Mortgage finance', 汽車零件: 'Auto parts', 商務服務: 'Business services', 工業通路: 'Industrial distribution', 電玩: 'Video games', 飯店: 'Hotels', 油田服務: 'Oilfield services', 零食: 'Snacks & confectionery', 科學儀器: 'Scientific instruments',
    航空: 'Airlines', 包裝食品: 'Packaged foods', 農產品: 'Farm products', 食品通路: 'Food distribution', 超市: 'Grocery stores', 百貨公司: 'Department stores', 專業零售: 'Specialty retail', 精品: 'Luxury goods', 服飾製造: 'Apparel manufacturing', 住宅營建: 'Homebuilders', 度假村與賭場: 'Resorts & casinos', 博弈: 'Gambling', 休閒: 'Leisure', 個人服務: 'Personal services', 汽車經銷: 'Auto dealerships', 休旅車: 'Recreational vehicles', 家具家電: 'Furnishings & appliances', 包裝: 'Packaging', 教育: 'Education', 啤酒: 'Brewers', 酒類: 'Wine & spirits', 醫療機構: 'Medical care facilities', 醫療資訊: 'Health information', 藥局: 'Pharmacies', 壽險: 'Life insurance', 特殊保險: 'Specialty insurance', 再保險: 'Reinsurance', 不動產服務: 'Real estate services', 零售不動產: 'Retail REITs', 住宅不動產: 'Residential REITs', 辦公不動產: 'Office REITs', 綜合不動產: 'Diversified REITs', 抵押不動產: 'Mortgage REITs', 飯店不動產: 'Hotel REITs', 天然氣: 'Gas utilities', 自來水: 'Water utilities', 綜合公用事業: 'Diversified utilities', 再生能源: 'Renewable utilities', 油氣鑽探: 'Oil & gas drilling', 鈾: 'Uranium', 鋁: 'Aluminum', 白銀: 'Silver', 肥料與農藥: 'Agricultural inputs', 建材: 'Building materials', 建材設備: 'Building products', 工業金屬礦業: 'Industrial metals & mining', 貴金屬礦業: 'Precious metals & mining', 物流: 'Freight & logistics', 貨運: 'Trucking', 海運: 'Marine shipping', 廢棄物處理: 'Waste management', 租賃: 'Rental & leasing', 人力服務: 'Staffing', 顧問服務: 'Consulting', 保全服務: 'Security services', 工具: 'Tools & accessories', 金屬加工: 'Metal fabrication', 污染防治: 'Pollution control', 廣播電視: 'Broadcasting', 出版: 'Publishing',
    道瓊工業: 'Dow Jones', 'S&P 500': 'S&P 500', '那斯達克 100': 'Nasdaq-100', 費城半導體: 'PHLX Semiconductor',
    // 加密貨幣
    迷因幣: 'Meme coins', 交易所平台幣: 'Exchange tokens', 隱私幣: 'Privacy coins', 預言機: 'Oracles', '二層網路 L2': 'Layer 2', '公鏈 L1': 'Layer 1', DeFi: 'DeFi', AI: 'AI', DePIN: 'DePIN', 'RWA 實體資產': 'Real-world assets', 支付: 'Payments',
  };
  // 銀行與券商的中文名（中文模式下並列原文）
  const firms = {
    'Goldman Sachs': '高盛', 'Morgan Stanley': '摩根士丹利', 'JP Morgan': '摩根大通', 'B of A Securities': '美銀證券', Citigroup: '花旗', UBS: '瑞銀', Barclays: '巴克萊', 'Deutsche Bank': '德意志銀行', HSBC: '匯豐', 'Wells Fargo': '富國銀行', 'RBC Capital': '加拿大皇家銀行', 'BMO Capital': '蒙特婁銀行', Scotiabank: '豐業銀行', 'TD Cowen': '道明', Nomura: '野村', Mizuho: '瑞穗', Macquarie: '麥格理', Jefferies: '傑富瑞', 'BNP Paribas': '法國巴黎銀行', 'BNP Paribas Exane': '法國巴黎銀行', 'Exane BNP Paribas': '法國巴黎銀行', 'Societe Generale': '法國興業銀行', Santander: '桑坦德銀行', Bernstein: '伯恩斯坦', 'CIBC': '加拿大帝國商業銀行', CLSA: '里昂證券', Daiwa: '大和', 'Daiwa Capital': '大和', 'DZ Bank': '德國中央合作銀行', 'KGI Securities': '凱基證券', CICC: '中金',
  };

  const saved = () => { try { return localStorage.getItem('sw-lang'); } catch { return null; } };
  // 瀏覽器語言清單裡有中文，或人在台灣時區，就先用中文；其他情況用英文
  const detect = () => {
    const zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } })();
    return zone === 'Asia/Taipei' || [navigator.language, ...(navigator.languages || [])].some((x) => /^zh\b/i.test(x || '')) ? 'zh' : 'en';
  };
  let lang = ['zh', 'en'].includes(saved()) ? saved() : detect();

  App.i18n = {
    get lang() { return lang; },
    // 選擇後記在這個瀏覽器；沒選過就跟著瀏覽器語言
    set(next) { lang = next; try { localStorage.setItem('sw-lang', next); } catch {} },
    follow() { if (!saved()) lang = detect(); },
    L: (zh, en) => (lang === 'en' ? en : zh),
    T: (s) => (lang === 'en' ? pairs[s] || s : s),
    list: (s) => (lang === 'en' ? s.split('、').map((x) => pairs[x] || x).join(', ') : s),
    firm: (s) => (s === 'B of A Securities' ? (lang === 'en' ? 'BofA Securities' : '美銀證券 BofA') : lang === 'en' || !firms[s] ? s : `${firms[s]} ${s}`),
  };
})();
