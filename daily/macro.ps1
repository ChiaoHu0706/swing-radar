# Cross-market figures for the page "Daily review": rates, dollar, volatility, crypto mood, Taiwan's institutional flows, calendar, headlines.
# Loaded by market-update.ps1 and built on its helpers. Writes macro.json, one row per figure; "part" says which source a row came from.
# Every part stands alone: one that fails keeps its rows of the last good file for a week, and the page shows their date.
# ETF flows and market-wide liquidations are left out on purpose: the free sources do not agree with the published figures.

function ConvertTo-RowJson($v) {
  if ($null -eq $v) { 'null' } elseif ($v -is [string]) { ConvertTo-JsonText $v } elseif ($v -is [bool]) { $v.ToString().ToLower() } elseif ($v -is [DateTime]) { ConvertTo-JsonText (ConvertTo-TimeText $v) }
  elseif ($v -is [Collections.IDictionary]) { '{' + (@(foreach ($k in $v.Keys) { (ConvertTo-JsonText $k) + ':' + (ConvertTo-RowJson $v[$k]) }) -join ',') + '}' }
  elseif ($v -is [Management.Automation.PSCustomObject]) { '{' + (@(foreach ($p in $v.PSObject.Properties) { (ConvertTo-JsonText $p.Name) + ':' + (ConvertTo-RowJson $p.Value) }) -join ',') + '}' }
  elseif ($v -is [Collections.IEnumerable]) { '[' + (@(foreach ($x in $v) { ConvertTo-RowJson $x }) -join ',') + ']' }
  else { ([double]$v).ToString('0.######', $inv) }
}
function Format-Time([DateTimeOffset]$t) { $t.UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ssZ', $inv) }
# A time in JSON: PowerShell 7 has already read it, Windows PowerShell leaves the text with its offset
function Read-Time($v) { if ($v -is [DateTime]) { [DateTimeOffset]$v.ToUniversalTime() } else { [DateTimeOffset]::Parse([string]$v, $inv) } }
# The items of a JSON list one by one: Windows PowerShell hands the whole list over as one object
function Get-Items([string]$Url, [int]$WaitMs = 1000) { $j = Get-Json $Url $WaitMs; foreach ($x in $j) { $x } }
function ConvertTo-Hundred($s) { [Math]::Round((ConvertTo-Num $s) / 1e8, 2) }

# Yahoo daily bars with four decimals: a yield moves by hundredths, where ConvertFrom-Yahoo keeps two decimals. Finished sessions only.
function ConvertFrom-YahooSeries($Json, [DateTimeOffset]$Clock, [int]$Keep = 130) {
  $res = $Json.chart.result[0]; $q = $res.indicators.quote[0]; $m = $res.meta; $off = [long]$m.gmtoffset; $p = $m.currentTradingPeriod.regular
  $dayOf = { param([long]$t) [DateTimeOffset]::FromUnixTimeSeconds($t + $off).ToString('yyyyMMdd', $inv) }
  $open = if ($Clock.ToUnixTimeSeconds() -lt [long]$p.end) { & $dayOf ([long]$p.start) } else { '99999999' }
  $o = [ordered]@{ d = @(); h = @(); l = @(); c = @() }; $was = ''; $stamps = @($res.timestamp); $hi = @($q.high); $lo = @($q.low); $cl = @($q.close)
  for ($i = [Math]::Max(0, $stamps.Count - $Keep - 1); $i -lt $stamps.Count; $i++) {
    $day = & $dayOf ([long]$stamps[$i]); $c = $cl[$i]
    if ($day -ge $open -or $day -eq $was -or $null -eq $c -or [double]$c -le 0) { continue }; $was = $day
    $o.d += [int]$day; $o.c += [Math]::Round([double]$c, 4); $o.h += [Math]::Round([double]$(if ($null -eq $hi[$i]) { $c } else { $hi[$i] }), 4); $o.l += [Math]::Round([double]$(if ($null -eq $lo[$i]) { $c } else { $lo[$i] }), 4)
  }
  if ($o.d.Count -lt 60) { throw "only $($o.d.Count) finished bars" }
  $o
}
# Adds one day to the lists of an earlier row, newest last. Days already there are overwritten.
function Join-Days($Old, [string[]]$Keys, $New, [int]$Keep) {
  $map = @{}; if ($Old) { for ($i = 0; $i -lt @($Old.d).Count; $i++) { $x = [ordered]@{}; foreach ($k in $Keys) { $x[$k] = @($Old.$k)[$i] }; $map[[int]@($Old.d)[$i]] = $x } }
  foreach ($d in $New.Keys) { $map[[int]$d] = $New[$d] }
  $days = @($map.get_Keys() | Sort-Object | Select-Object -Last $Keep); $o = [ordered]@{ d = $days }; foreach ($k in $Keys) { $o[$k] = @(foreach ($d in $days) { $map[$d][$k] }) }; $o
}
function New-Row([string]$Symbol, [string]$Kind, $Fields) { $r = [ordered]@{ symbol = $Symbol; kind = $Kind }; foreach ($k in $Fields.Keys) { $r[$k] = $Fields[$k] }; $r }

# ---------- Crypto ----------
function Get-MacroCoins {
  $j = Get-Json 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true' 20000
  foreach ($x in @(@('BTC', 'bitcoin'), @('ETH', 'ethereum'))) { $c = $j.($x[1]); if ([double]$c.usd -le 0) { throw "no price for $($x[0])" }; New-Row $x[0] 'coin' ([ordered]@{ price = $c.usd; chg = $c.usd_24h_change; at = Format-Time ([DateTimeOffset]::FromUnixTimeSeconds([long]$c.last_updated_at)) }) }
}
function Get-MacroCap {
  $g = (Get-Json 'https://api.coingecko.com/api/v3/global' 20000).data; $at = [DateTimeOffset]::FromUnixTimeSeconds([long]$g.updated_at); $btc = [Math]::Round([double]$g.market_cap_percentage.btc, 2); $eth = [Math]::Round([double]$g.market_cap_percentage.eth, 2)
  if ($btc -le 0 -or $btc -ge 100) { throw 'no share for Bitcoin' }
  # The change in this answer has contradicted every large coin (-2.1% on a day most of them rose 1%), so it is summed up from the 250 largest coins
  $chg = $null; try { $cap = 0.0; $up = 0.0; foreach ($c in (Get-Items 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1' 20000)) { if ($c.market_cap -and $null -ne $c.market_cap_change_24h) { $cap += [double]$c.market_cap; $up += [double]$c.market_cap_change_24h } }; if ($cap -gt 0.8 * [double]$g.total_market_cap.usd) { $chg = [Math]::Round(100 * $up / ($cap - $up), 2) } } catch {}
  # The share of Bitcoin has no free history, so it is collected from day to day
  $past = Join-Days $old['cap'] @('btc', 'eth') @{ $at.ToString('yyyyMMdd', $inv) = @{ btc = $btc; eth = $eth } } 60
  New-Row 'cap' 'cap' ([ordered]@{ usd = [double]$g.total_market_cap.usd; chg = $chg; at = Format-Time $at; d = $past.d; btc = $past.btc; eth = $past.eth })
}
function Get-MacroFear {
  $a = @((Get-Json 'https://api.alternative.me/fng/?limit=30').data); if ($a.Count -lt 2) { throw 'no index values' }; [array]::Reverse($a)
  New-Row 'fear' 'fear' ([ordered]@{ d = @($a | ForEach-Object { [int][DateTimeOffset]::FromUnixTimeSeconds([long]$_.timestamp).ToString('yyyyMMdd', $inv) }); c = @($a | ForEach-Object { [int]$_.value }) })
}
# Three exchanges that all settle every eight hours, so their rates can be averaged, weighted by open interest
function Get-MacroFunding {
  $j = @(Get-Items 'https://api.coingecko.com/api/v3/derivatives' 20000)
  foreach ($q in @(@('BTC', @{ 'Binance (Futures)' = 'BTCUSDT'; 'OKX (Futures)' = 'BTC-USDT-SWAP'; 'Bybit (Futures)' = 'BTCUSDT' }), @('ETH', @{ 'Binance (Futures)' = 'ETHUSDT'; 'OKX (Futures)' = 'ETH-USDT-SWAP'; 'Bybit (Futures)' = 'ETHUSDT' }))) {
    $x = @($j | Where-Object { $_.contract_type -eq 'perpetual' -and $q[1][[string]$_.market] -eq $_.symbol -and [double]$_.open_interest -gt 0 }); $oi = ($x | Measure-Object open_interest -Sum).Sum
    if ($x.Count -lt 2) { if ($q[0] -eq 'BTC') { throw "only $($x.Count) exchanges listed" }; continue }
    $sum = 0.0; foreach ($e in $x) { $sum += [double]$e.funding_rate * [double]$e.open_interest }
    New-Row "funding-$($q[0])" 'funding' ([ordered]@{ coin = $q[0]; rate = [Math]::Round($sum / $oi, 5); oi = [Math]::Round($oi); n = $x.Count; at = $stamp })
  }
}
function Get-MacroSectors {
  $j = @(Get-Items 'https://api.coingecko.com/api/v3/coins/categories' 20000); $n = 0
  foreach ($c in $j) { if ($coin.ContainsKey([string]$c.id) -and $null -ne $c.market_cap_change_24h) { $n++; New-Row "sector-$($c.id)" 'sector' ([ordered]@{ name = $coin[[string]$c.id]; chg = [Math]::Round([double]$c.market_cap_change_24h, 2); cap = [Math]::Round([double]$c.market_cap); at = $stamp }) } }
  if ($n -lt 6) { throw "only $n categories" }
}

# ---------- Rates, dollar, volatility ----------
function Get-MacroYahoo {
  $names = '^TNX', 'DX-Y.NYB', '^VIX', 'TWD=X'; $got = Get-Batch @($names | ForEach-Object { Get-YahooUrl $_ }) 2
  foreach ($s in $names) { New-Row $s 'series' (ConvertFrom-YahooSeries ($got[(Get-YahooUrl $s)] | ConvertFrom-Json) $now) }
}

# ---------- Taiwan ----------
function Get-Months([int]$Count) { $t = $now.ToOffset([TimeSpan]::FromHours(8)).DateTime; for ($i = $Count - 1; $i -ge 0; $i--) { $t.AddDays(1 - $t.Day).AddMonths(-$i) } }
# Closing level of the OTC index: five months on the first run, afterwards only this month and the one before
function Get-MacroOtc {
  $new = @{}; $k = $old['otc']; $n = if ($k -and @($k.d).Count -ge 80) { 2 } else { 6 }
  foreach ($mo in (Get-Months $n)) {
    foreach ($x in @((Get-Json "https://www.tpex.org.tw/www/zh-tw/indexInfo/inx?date=$($mo.ToString('yyyy/MM/dd', $inv))&response=json" 3000).tables[0].data | Where-Object { $_ })) { $c = ConvertTo-Num $x[4]; if ($c -gt 0) { $new[[string]$x[0] -replace '\D', ''] = @{ h = ConvertTo-Num $x[2]; l = ConvertTo-Num $x[3]; c = $c } } }
    Start-Sleep -Milliseconds 600
  }
  if (-not $new.Count) { throw 'no index values' }
  New-Row 'otc' 'series' (Join-Days $k @('h', 'l', 'c') $new 130)
}
# Turnover of the listed market in NT$100 million
function Get-MacroTurnover {
  $new = @{}
  foreach ($mo in (Get-Months 2)) { foreach ($x in @((Get-Json "https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date=$($mo.ToString('yyyyMMdd', $inv))&response=json" 3000).data | Where-Object { $_ })) { $new[(ConvertFrom-RocDate ($x[0] -replace '^(\d{2})/', '0$1/'))] = @{ c = ConvertTo-Hundred $x[2] } }; Start-Sleep -Seconds 2 }
  if (-not $new.Count) { throw 'no turnover' }
  $row = New-Row 'turnover' 'days' (Join-Days $old['turnover'] @('c') $new 40); $script:sessions = @($row.d); $row
}
# Net purchases of the three kinds of institutions in NT$100 million, one request a day
function Get-MacroFlows {
  if (-not $script:sessions) { throw 'the list of sessions is missing' }
  $k = $old['flows']; $have = @(if ($k) { $k.d }); $new = @{}
  foreach ($d in @($script:sessions | Select-Object -Last 6 | Where-Object { $have -notcontains $_ })) {
    $j = Get-Json "https://www.twse.com.tw/rwd/zh/fund/BFI82U?type=day&dayDate=$d&response=json" 3000; Start-Sleep -Seconds 2
    if ($j.stat -ne 'OK' -or [string]$j.date -ne [string]$d) { continue }
    $x = @{ foreign = 0.0; trust = 0.0; dealer = 0.0; total = 0.0 }
    foreach ($r in $j.data) { $key = switch -Regex ($r[0]) { '^自營商' { 'dealer' } '^投信' { 'trust' } '^外資' { 'foreign' } '^合計' { 'total' } }; if ($key) { $x[$key] += (ConvertTo-Num $r[3]) / 1e8 } }
    if ([Math]::Abs($x.foreign + $x.trust + $x.dealer - $x.total) -gt 0.5) { throw "the flows of $d do not add up" }
    foreach ($key in @($x.get_Keys())) { $x[$key] = [Math]::Round($x[$key], 2) }; $new[[string]$d] = $x
  }
  if (-not $new.Count -and -not $k) { throw 'no flows' }
  New-Row 'flows' 'days' (Join-Days $k @('foreign', 'trust', 'dealer', 'total') $new 40)
}
function Get-MacroOtcFlows {
  $j = @(Get-Items 'https://www.tpex.org.tw/openapi/v1/tpex_3insti_summary'); $pick = { param($n) $r = @($j | Where-Object { $_.Investor.Trim() -eq $n })[0]; if (-not $r) { throw "no row for $n" }; ConvertTo-Hundred $r.Net }
  $f = & $pick '外資及陸資合計'; $t = & $pick '投信'; $d = & $pick '自營商合計'
  New-Row 'flows-otc' 'days' (Join-Days $old['flows-otc'] @('foreign', 'trust', 'dealer', 'total') @{ (ConvertFrom-RocDate $j[0].Date) = @{ foreign = $f; trust = $t; dealer = $d; total = [Math]::Round($f + $t + $d, 2) } } 40)
}
# Open interest of TAIEX futures, long minus short, in contracts. The exchange's open data holds the latest session only, so the days add up from run to run.
# The file is written early in the morning after. The web page had the figures by the afternoon, but it wants a browser check since January 2027 and is left alone.
# Since then the exchange also refuses the machines of GitHub, at every address: this one, the web page and the download registered as data.gov.tw/dataset/11596.
# No other official source has these positions, so Update-Macro notes why they are missing, and every run asks again.
function Get-MacroFutures {
  $new = @{}
  foreach ($x in (Get-Items 'https://openapi.taifex.com.tw/v1/MarketDataOfMajorInstitutionalTradersDetailsOfFuturesContractsBytheDate' 3000)) {
    if ($x.ContractCode -ne '臺股期貨') { continue }
    $d = [string]$x.Date; $key = switch -Regex ($x.Item) { '^自營商' { 'dealer' } '^投信' { 'trust' } '^外資' { 'foreign' } }
    if (-not $key -or $d -notmatch '^\d{8}$') { throw "unexpected row '$($x.Item)' of '$d'" }
    $net = ConvertTo-Num $x.'OpenInterest(Net)'
    if ((ConvertTo-Num $x.'OpenInterest(Long)') - (ConvertTo-Num $x.'OpenInterest(Short)') -ne $net) { throw "the open interest of $d does not add up" }
    if (-not $new.ContainsKey($d)) { $new[$d] = @{} }; $new[$d][$key] = $net
  }
  if (-not $new.Count -or @($new.Values | Where-Object { $_.Count -ne 3 }).Count) { throw 'no open interest' }
  New-Row 'futures' 'days' (Join-Days $old['futures'] @('foreign', 'trust', 'dealer') $new 40)
}

# Minutes between two matches in the text of a disposition: "每2分鐘", "每二十分鐘". 0 when the text does not say.
function ConvertTo-Minutes([string]$Text) {
  if ($Text -notmatch '每\s*(\d+|[一二三四五六七八九十]+)\s*分鐘') { return 0 }
  $n = $Matches[1]; if ($n -match '^\d+$') { return [int]$n }
  $digit = '零一二三四五六七八九'; $ten = $n.IndexOf('十'); if ($ten -lt 0) { return $digit.IndexOf($n[0]) }
  $tens = if ($ten -gt 0) { $digit.IndexOf($n[0]) } else { 1 }; $ones = if ($ten -lt $n.Length - 1) { $digit.IndexOf($n[$n.Length - 1]) } else { 0 }
  10 * $tens + $ones
}
# Stocks under disposition: matched only every few minutes and paid for in advance. One row of lists, so that an empty list differs from one that was not fetched.
# Warrants and convertible bonds are on the same lists and are left out.
function Get-MacroDisposal {
  $all = @(foreach ($x in (Get-Items 'https://openapi.twse.com.tw/v1/announcement/punish' 3000)) { , @([string]$x.Code, [string]$x.DispositionPeriod, [string]$x.Detail) })
  $all += @(foreach ($x in (Get-Items 'https://www.tpex.org.tw/openapi/v1/tpex_disposal_information' 3000)) { , @([string]$x.SecuritiesCompanyCode, [string]$x.DispositionPeriod, [string]$x.DisposalCondition) })
  $o = [ordered]@{ code = @(); from = @(); to = @(); every = @() }
  foreach ($x in $all) {
    $code = $x[0].Trim(); if ($code -notmatch '^\d{4}$') { continue }
    $p = $x[1] -split '[～~]'; if ($p.Count -ne 2) { throw "unexpected period '$($x[1])' for $code" }
    $o.code += $code; $o.from += [int](ConvertFrom-RocDate $p[0]); $o.to += [int](ConvertFrom-RocDate $p[1]); $o.every += ConvertTo-Minutes $x[2]
  }
  New-Row 'disposal' 'disposal' $o
}

# ---------- Calendar and headlines ----------
# In quiet weeks the calendar marks even these US releases as low impact
$watched = 'Unemployment Claims|Unemployment Rate|Employment Change|JOLTS|\bPMI\b|\bCPI\b|\bPPI\b|\bPCE\b|\bGDP\b|Retail Sales|Durable Goods|Consumer (Confidence|Sentiment)|Federal Funds|FOMC'
function Get-MacroCalendar {
  $j = @(Get-Items 'https://nfs.faireconomy.media/ff_calendar_thisweek.json' 20000); if ($j.Count -lt 5) { throw 'the calendar is empty' }; $i = 0
  foreach ($e in $j) {
    if (-not (($e.country -eq 'USD' -and ($e.impact -in 'High', 'Medium', 'Holiday' -or $e.title -match $watched)) -or ($e.country -in 'JPY', 'CNY', 'EUR' -and $e.impact -eq 'High'))) { continue }
    $i++; New-Row ('event-{0:00}' -f $i) 'event' ([ordered]@{ at = Format-Time (Read-Time $e.date); country = [string]$e.country; title = [Net.WebUtility]::HtmlDecode([string]$e.title); impact = [string]$e.impact; forecast = [string]$e.forecast; previous = [string]$e.previous })
  }
}
# The next rate decision, from the Federal Reserve's own page: second day of the meeting, 14:00 in Washington
function Get-MacroFomc {
  $t = (Get-Text 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm') -replace '<[^>]+>', ' ' -replace '\s+', ' '
  $zone = try { [TimeZoneInfo]::FindSystemTimeZoneById('Eastern Standard Time') } catch { [TimeZoneInfo]::FindSystemTimeZoneById('America/New_York') }
  $all = @(foreach ($y in [regex]::Matches($t, '(20\d\d) FOMC Meetings (.*?)(?=20\d\d FOMC Meetings|$)')) {
    foreach ($m in [regex]::Matches($y.Groups[2].Value, '\b(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2})-(\d{1,2})\b')) {
      $day = [DateTime]::ParseExact("$($m.Groups[1].Value) $($m.Groups[3].Value) $($y.Groups[1].Value)", 'MMMM d yyyy', $inv).AddHours(14); [DateTimeOffset]::new($day, $zone.GetUtcOffset($day))
    }
  })
  $next = $all | Where-Object { $_ -gt $now.AddHours(-24) } | Sort-Object | Select-Object -First 1; if (-not $next) { throw 'no coming meeting on the page' }
  New-Row 'fomc' 'event' ([ordered]@{ at = Format-Time $next; country = 'USD'; title = 'FOMC Rate Decision'; impact = 'High'; forecast = ''; previous = '' })
}
# Result dates of the whole pool: those of the largest companies within ten days for the calendar, all of the next 60 days for the pages of the stocks
function Get-MacroEarnings {
  $names = [ordered]@{}; $large = @{}
  foreach ($q in @(@('us', 60), @('tw', 40))) {
    $m = $q[0]; $i = 0; foreach ($x in (Get-Pool $m)) { $s = Get-YahooName $m $x.code $x.otc; $names[$s] = @($m, $x.code); if ($i++ -lt $q[1]) { $large[$s] = 1 } }
  }
  if (-not $names.Count) { throw 'no stock lists' }
  $all = @($names.Keys); $y = Get-YahooSession
  try { $res = @(for ($i = 0; $i -lt $all.Count; $i += 100) { ($y.client.GetStringAsync("https://query1.finance.yahoo.com/v7/finance/quote?symbols=$([Uri]::EscapeDataString($all[$i..([Math]::Min($i + 100, $all.Count) - 1)] -join ','))&fields=earningsTimestamp,earningsTimestampStart,isEarningsDateEstimate&crumb=$([Uri]::EscapeDataString($y.crumb))").Result | ConvertFrom-Json).quoteResponse.result }) } finally { $y.client.Dispose() }
  if ($res.Count -lt 0.5 * $names.Count) { throw "only $($res.Count) of $($names.Count) names answered" }
  $from = $now.AddHours(-24).ToUnixTimeSeconds(); $to = $now.AddDays(60).ToUnixTimeSeconds(); $soon = $now.AddDays(10).ToUnixTimeSeconds(); $days = @{ us = @(); tw = @() }
  foreach ($r in $res) { $t = @($r.earningsTimestamp, $r.earningsTimestampStart | Where-Object { $_ -and [long]$_ -ge $from -and [long]$_ -le $to } | Sort-Object)[0]; $n = $names[[string]$r.symbol]; if (-not $t -or -not $n) { continue }
    # the day in Taipei or New York
    $days[$n[0]] += , @($n[1], [int][DateTimeOffset]::FromUnixTimeSeconds([long]$t + $(if ($n[0] -eq 'tw') { 28800 } else { -18000 })).ToString('yyyyMMdd', $inv), [int][bool]$r.isEarningsDateEstimate)
    if ([long]$t -le $soon -and $large.ContainsKey([string]$r.symbol)) { New-Row "earnings-$($n[1])" 'earnings' ([ordered]@{ at = Format-Time ([DateTimeOffset]::FromUnixTimeSeconds([long]$t)); market = $n[0]; code = $n[1]; estimate = [bool]$r.isEarningsDateEstimate }) } }
  foreach ($m in 'us', 'tw') { New-Row "results-$m" 'results' ([ordered]@{ market = $m; code = @($days[$m] | ForEach-Object { $_[0] }); day = @($days[$m] | ForEach-Object { $_[1] }); estimate = @($days[$m] | ForEach-Object { $_[2] }) }) }
}
$newsSkip = '速報|Factset|懶人包|金色財經|日報|盤中|運勢|造富|身價|捐'
$newsMacro = '聯準會|\bFed\b|FOMC|鮑爾|升息|降息|利率決|利率會|通膨|\bCPI\b|\bPCE\b|\bPPI\b|\bPMI\b|\bGDP\b|非農|初領|失業|美債|殖利率|央行|日銀|歐銀|美元指數|關稅|油價|經濟數據|經濟成長|衰退|流動性'
# The crypto desk also carries a lot of opinion and promotion, so only rules, funds, breaches and price moves are taken
$newsCoin = '監管|法案|禁令|核准|批准|起訴|制裁|\bSEC\b|\bCFTC\b|\bETF\b|穩定幣|駭客|遭駭|被盜|爆倉|清算|比特幣.{0,8}(漲|跌|破|站上|失守)|以太.{0,8}(漲|跌|破|站上|失守)'
$newsTrade = '財報|法說|營收|財測|台積電|輝達|費半|半導體|晶片|伺服器|外資|封關|開紅盤|美股|台股|比特幣|以太|穩定幣|加密|監管|\bSEC\b|\bCFTC\b|\bETF\b|出口管制|反壟斷'
# Only title, time and link: the article stays with its publisher
function Get-MacroNews {
  $seen = @{}; $rows = @{ macro = @(); trade = @(); coin = @() }; $lost = 0; $since = $now.AddHours(-40).ToUnixTimeSeconds()
  try { foreach ($x in ([xml](Get-Text 'https://www.federalreserve.gov/feeds/press_monetary.xml').TrimStart([char]0xFEFF)).rss.channel.item) { $t = [DateTimeOffset]::Parse([string]$(if ($x.pubDate -is [string]) { $x.pubDate } else { $x.pubDate.InnerText }), $inv); $ti = if ($x.title -is [string]) { $x.title } else { $x.title.InnerText }; $li = if ($x.link -is [string]) { $x.link } else { $x.link.InnerText }; if ($t -gt $now.AddDays(-4) -and $li -match '^https://www\.federalreserve\.gov/') { $rows.macro += , @($t.ToUnixTimeSeconds(), $ti.Trim(), $li.Trim(), 'Federal Reserve') } } } catch { $lost++ }
  foreach ($c in 'wd_macro', 'us_stock', 'tw_stock', 'bc') {
    try { $a = @((Get-Json "https://api.cnyes.com/media/api/v1/newslist/category/$c`?limit=30").items.data) } catch { $lost++; continue }
    foreach ($x in $a) {
      $ti = [Net.WebUtility]::HtmlDecode([string]$x.title).Trim(); if (-not $ti -or [long]$x.publishAt -lt $since -or $seen.ContainsKey([string]$x.newsId) -or $ti -cmatch $newsSkip) { continue }
      $topic = if ($c -in 'wd_macro', 'us_stock' -and $ti -cmatch $newsMacro) { 'macro' } elseif ($c -eq 'bc') { if ($ti -cmatch $newsCoin) { 'coin' } else { continue } } elseif ($c -ne 'wd_macro' -and $ti -cmatch $newsTrade) { 'trade' } else { continue }
      $seen[[string]$x.newsId] = 1; $rows[$topic] += , @([long]$x.publishAt, $ti, "https://news.cnyes.com/news/id/$([long]$x.newsId)", '鉅亨網')
    }
  }
  if ($lost -ge 4) { throw 'no headline source answered' }
  $newest = { param($list, $n) @($list | Sort-Object { -$_[0] } | Select-Object -First $n) }
  $rows.trade = @(& $newest $rows.trade 5) + @(& $newest $rows.coin 3)
  foreach ($topic in 'macro', 'trade') { $i = 0; foreach ($n in (& $newest $rows[$topic] 8)) { $i++; New-Row "news-$topic-$i" 'news' ([ordered]@{ topic = $topic; at = Format-Time ([DateTimeOffset]::FromUnixTimeSeconds($n[0])); title = $n[1]; url = $n[2]; source = $n[3] }) } }
}

function Update-Macro {
  $warn = New-Object Collections.ArrayList; $old = Get-LastGood 'macro'; $rows = New-Object Collections.ArrayList; $fresh = 0; $script:sessions = $null
  $today = [int]$now.ToOffset([TimeSpan]::FromHours(8)).ToString('yyyyMMdd', $inv); $oldest = [int]$now.ToOffset([TimeSpan]::FromHours(8)).AddDays(-7).ToString('yyyyMMdd', $inv)
  # turnover comes before flows, futures, chips and margin, which take the list of sessions from it.
  # The record of the candidates and the earlier months, quarters and weeks cannot be fetched again, so they are kept however long that part fails.
  $keepers = 'picks', 'revenue', 'eps', 'holders'
  $parts = [ordered]@{ yahoo = 'Get-MacroYahoo'; turnover = 'Get-MacroTurnover'; flows = 'Get-MacroFlows'; futures = 'Get-MacroFutures'; otc = 'Get-MacroOtc'; otcflows = 'Get-MacroOtcFlows'; disposal = 'Get-MacroDisposal'; chips = 'Get-MacroChips'; margin = 'Get-MacroMargin'; dividends = 'Get-MacroDividends'; usdividends = 'Get-MacroUsDividends'; revenue = 'Get-MacroRevenue'; value = 'Get-MacroValue'; eps = 'Get-MacroEps'; holders = 'Get-MacroHolders'; picks = 'Get-MacroPicks'; coins = 'Get-MacroCoins'; cap = 'Get-MacroCap'; fear = 'Get-MacroFear'; funding = 'Get-MacroFunding'; sectors = 'Get-MacroSectors'; calendar = 'Get-MacroCalendar'; fomc = 'Get-MacroFomc'; earnings = 'Get-MacroEarnings'; news = 'Get-MacroNews' }
  foreach ($part in $parts.Keys) {
    try { $got = @(& $parts[$part]); foreach ($r in $got) { $r['part'] = $part; $r['got'] = $today; [void]$rows.Add($r) }; $fresh++ }
    catch {
      $kept = @($old.Values | Where-Object { $_.part -eq $part -and ([int]$_.got -ge $oldest -or $keepers -contains $part) }); foreach ($r in $kept) { [void]$rows.Add($r) }
      if ($part -eq 'turnover' -and $kept.Count) { $script:sessions = @($kept[0].d) }
      $why = $_.Exception; while ($why.InnerException) { $why = $why.InnerException }; [void]$warn.Add("$part failed, $($kept.Count) earlier rows kept: $($why.Message)")
      # Tells the page and the prompt why there are no newer positions. Without "part" it is not kept for the next run, so it goes as soon as the source answers
      if ($part -eq 'futures') { [void]$rows.Add((New-Row 'futures-note' 'note' ([ordered]@{ refused = $why.Message -match '\b403\b' }))) }
    }
  }
  if ($fresh -lt $parts.Count - 6) { throw "only $fresh of $($parts.Count) parts answered: $($warn -join ' | ')" }
  $meta = @(@('美債殖利率、美元指數、VIX、美元兌新台幣', 'Yahoo Finance 日線，未收盤的當日不列入；匯率是國際報價，和台北外匯市場收盤略有差距'), @('台股籌碼、處置股與除權息', '證交所、櫃買中心、期貨交易所'), @('台股基本面', '證交所與櫃買中心的月營收、每季財報與本益比，集保結算所每週公布的股權分散表'), @('美股除息日與財報日', 'Yahoo Finance'), @('候選名單紀錄', '每天依本站規則算出的候選股與之後的漲跌，從開始記錄那天起累積'), @('加密貨幣', 'CoinGecko（價格、市值、資金費率、類別），Alternative.me（恐懼與貪婪指數）'), @('行事曆與消息', 'Forex Factory、聯準會、Yahoo Finance、鉅亨網；消息只列標題與連結'))
  $text = '{"rows":[' + "`n" + (@($rows | ForEach-Object { ConvertTo-RowJson $_ }) -join ",`n") + "`n" + '],"meta":[' + ((@($meta | ForEach-Object { '{"label":' + (ConvertTo-JsonText $_[0]) + ',"value":' + (ConvertTo-JsonText $_[1]) + '}' })) -join ',') + ']}'
  [void]($text | ConvertFrom-Json); $path = Join-Path $OutDir 'macro.json'; [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $false))
  [ordered]@{ ok = $true; asOf = $today; rows = $rows.Count; file = $path; bytes = (Get-Item $path).Length; sha256 = (Get-FileHash $path -Algorithm SHA256).Hash.ToLower(); warnings = @($warn) }
}
