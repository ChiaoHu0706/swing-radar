# Per-stock figures for the page: institutions, margin and fundamentals (Taiwan), ex-dividend days, and the daily record of the candidates.
# Loaded by market-update.ps1. The parts run inside Update-Macro (macro.ps1), end up in macro.json and use its helpers; $old is the last good macro.json.
# These rows keep whole days or lists per stock, so they are only read by the page for the stock that is shown.

# Names of one market as @{ code; otc }: from this run's lists, or the last good file when only this part runs
function Get-Pool([string]$Market) {
  if ($script:closes.Contains($Market)) { foreach ($s in $script:closes[$Market].get_Keys()) { @{ code = [string]$s; otc = $script:otcCodes.ContainsKey([string]$s) } } }
  else { foreach ($r in (Get-LastGood $Market).Values) { if ($r.board -ne 'index') { @{ code = [string]$r.symbol; otc = $r.board -eq 'tpex' } } } }
}
function Get-YahooName([string]$Market, [string]$Code, [bool]$Otc) { if ($Market -ne 'tw') { $Code } elseif ($Otc) { "$Code.TWO" } else { "$Code.TW" } }
function Format-Slash($Day) { $s = [string]$Day; $s.Substring(0, 4) + '/' + $s.Substring(4, 2) + '/' + $s.Substring(6) }

# ---------- Institutions and margin, one request a day and exchange ----------
$chipDays = 20; $chipBatch = 7   # days kept, and the most a single run catches up on
# Reads the sessions that are still missing, newest first. A day counts only when both exchanges have it, so a day that is not out yet is asked for again next time.
function Read-Sessions([string]$Kind, [string[]]$Keys, [scriptblock]$Read, [double]$Missing) {
  if (-not $script:sessions) { throw 'the list of sessions is missing' }
  $had = @{}; $have = @{}; foreach ($r in $old.Values) { if ($r.kind -eq $Kind) { $had[[string]$r.code] = $r; foreach ($d in $r.d) { $have[[int]$d] = 1 } } }
  $todo = @($script:sessions | Select-Object -Last $chipDays | Where-Object { -not $have.ContainsKey([int]$_) } | Sort-Object -Descending | Select-Object -First $chipBatch); $days = [ordered]@{}
  foreach ($d in $todo) { $x = & $Read ([string]$d); if ($x) { $days[[string]$d] = $x } }
  if (-not $days.Count -and -not $had.Count) { throw 'no day could be read' }
  foreach ($q in (Get-Pool 'tw')) {
    $new = @{}
    foreach ($d in $days.Keys) {
      $v = $days[$d][$q.code]; if (-not $v) { if ([double]::IsNaN($Missing)) { continue }; $v = @($Keys | ForEach-Object { $Missing }) }
      $x = [ordered]@{}; for ($i = 0; $i -lt $Keys.Count; $i++) { $x[$Keys[$i]] = $v[$i] }; $new[$d] = $x
    }
    if (-not $new.Count -and -not $had.ContainsKey($q.code)) { continue }
    $f = Join-Days $had[$q.code] $Keys $new $chipDays; $f.Insert(0, 'code', $q.code); New-Row "$Kind-$($q.code)" $Kind $f
  }
}
# One day of every stock as code -> values, or nothing when one of the exchanges does not have the day.
# Net purchases in lots of 1,000 shares: foreign investors, trusts, dealers
function Read-ChipDay([string]$d) {
  $lots = { param($s) [int][Math]::Round((ConvertTo-Num $s) / 1000) }; $map = @{}   # [int] because PowerShell 7 writes a small sale as -0
  $a = Get-Json "https://www.twse.com.tw/rwd/zh/fund/T86?date=$d&selectType=ALLBUT0999&response=json" 5000; Start-Sleep -Seconds 3
  if ($a.stat -ne 'OK' -or [string]$a.date -ne $d) { return }
  $b = (Get-Json "https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?type=Daily&sect=EW&date=$(Format-Slash $d)&response=json" 5000).tables[0]; Start-Sleep -Milliseconds 600
  if (-not @($b.data).Count -or (ConvertFrom-RocDate $b.date) -ne $d) { return }
  # column of the code, the foreign ones, trusts, dealers, total
  foreach ($q in @(@($a.data, @(4, 7), 10, 11, 18), @($b.data, @(10), 13, 22, 23))) {
    foreach ($r in $q[0]) {
      $code = ([string]$r[0]).Trim(); if ($code -notmatch '^\d{4}$') { continue }
      $f = 0.0; foreach ($i in $q[1]) { $f += ConvertTo-Num $r[$i] }; $t = ConvertTo-Num $r[$q[2]]; $e = ConvertTo-Num $r[$q[3]]
      if ([Math]::Abs($f + $t + $e - (ConvertTo-Num $r[$q[4]])) -gt 1) { throw "the institutions of $code on $d do not add up" }
      $map[$code] = @((& $lots $f), (& $lots $t), (& $lots $e))
    }
  }
  $map
}
# Balances of margin loans and short sales in lots
function Read-MarginDay([string]$d) {
  $map = @{}
  $a = Get-Json "https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=$d&selectType=STOCK&response=json" 5000; Start-Sleep -Seconds 3
  if ($a.stat -ne 'OK' -or [string]$a.date -ne $d -or @($a.tables).Count -lt 2 -or -not @($a.tables[1].data).Count) { return }
  $b = Get-Json "https://www.tpex.org.tw/www/zh-tw/margin/balance?date=$(Format-Slash $d)&response=json" 5000; Start-Sleep -Milliseconds 600
  if ([string]$b.date -ne $d -or -not @($b.tables[0].data).Count) { return }
  # code, balance before, bought, sold, repaid, balance today, short balance today
  foreach ($q in @(@($a.tables[1].data, 5, 2, 3, 4, 6, 12), @($b.tables[0].data, 2, 3, 4, 5, 6, 14))) {
    foreach ($r in $q[0]) {
      $code = ([string]$r[0]).Trim(); if ($code -notmatch '^\d{4}$') { continue }; $v = @(foreach ($i in 1..6) { ConvertTo-Num $r[$q[$i]] })
      if ($v[0] + $v[1] - $v[2] - $v[3] -ne $v[4]) { throw "the margin balance of $code on $d does not add up" }
      $map[$code] = @($v[4], $v[5])
    }
  }
  $map
}
# The same day is asked for once a run, for the pool here and for every stock in wide.ps1
function Read-Day([string]$Kind, [string]$d) {
  $k = "$Kind $d"; if ($script:dayMaps.ContainsKey($k)) { return $script:dayMaps[$k] }
  $x = switch ($Kind) { 'chip' { Read-ChipDay $d } 'margin' { Read-MarginDay $d } 'bars' { Read-BarDay $d } }; if ($x) { $script:dayMaps[$k] = $x; $x }
}
# A stock no institution traded is not on the list, which is a zero. One that cannot be bought on margin is not on the list either and gets no row.
$chipKeys = 'foreign', 'trust', 'dealer'; $marginKeys = 'long', 'short'
function Get-MacroChips { Read-Sessions 'chip' $chipKeys { param($d) Read-Day 'chip' $d } 0 }
function Get-MacroMargin { Read-Sessions 'margin' $marginKeys { param($d) Read-Day 'margin' $d } ([double]::NaN) }

# ---------- A year of the same figures, in a file of its own ----------
# history.json is only loaded by the page when somebody tests a rule on these figures or looks at older days, so macro.json stays small.
# The newest days are copied from macro.json. Older ones are fetched once, a few with every run and newest first, until the year is complete.
# One row of days per kind, and one row per stock with a value for each of them. null is unknown: a stock that has joined the pool since that day was fetched.
$yearDays = 250; $yearBatch = 15; $yearUntil = 780   # sessions kept, the most one run fetches of each kind, and the second of the run after which it fetches no more: this comes last, and the run is stopped after 900
function Join-Year([string]$Kind, [string[]]$Keys, [int[]]$Year, $Was, $Near, [scriptblock]$Read, $Missing, $Warn) {
  $had = @{}; foreach ($r in $Was.Values) { if ($r.kind -eq $Kind) { $had[[string]$r.code] = $r } }
  $at = @{}; if ($Was["days-$Kind"]) { $i = 0; foreach ($d in $Was["days-$Kind"].d) { $at[[int]$d] = $i++ } }
  $new = @{}; $recent = @{}; foreach ($r in $Near.Values) { if ($r.kind -eq $Kind) { $m = @{}; $i = 0; foreach ($d in $r.d) { $m[[int]$d] = $i++; $recent[[int]$d] = 1 }; $new[[string]$r.code] = @{ row = $r; at = $m } } }
  $got = @{}; $failed = 0
  foreach ($d in @($Year | Where-Object { -not $at.ContainsKey($_) -and -not $recent.ContainsKey($_) } | Sort-Object -Descending | Select-Object -First $yearBatch)) {
    if ($watch.Elapsed.TotalSeconds -gt $yearUntil) { break }
    # One bad day is stepped over, or the older ones would never be reached. Two in a row mean that the host refuses.
    try { $x = & $Read ([string]$d); $failed = 0; if ($x) { $got[$d] = $x } } catch { [void]$Warn.Add("$Kind of $d could not be read: $($_.Exception.Message)"); if (++$failed -ge 2) { break } }
  }
  $days = @($Year | Where-Object { $at.ContainsKey($_) -or $recent.ContainsKey($_) -or $got.ContainsKey($_) }); if (-not $days.Count) { return }
  New-Row "days-$Kind" 'days' ([ordered]@{ d = $days }); $n = $Keys.Count
  foreach ($q in (Get-Pool 'tw')) {
    $c = $q.code; $a = $had[$c]; $b = $new[$c]; $old0 = @{}; $new0 = @{}; $out = @{}; $any = $false
    foreach ($k in $Keys) { $out[$k] = New-Object Collections.Generic.List[object]; if ($a) { $old0[$k] = @($a.$k) }; if ($b) { $new0[$k] = @($b.row.$k) } }
    foreach ($d in $days) {
      $i = if ($b) { $b.at[$d] } else { $null }
      if ($null -ne $i) { foreach ($k in $Keys) { $out[$k].Add($new0[$k][$i]) }; $any = $true }
      elseif ($got.ContainsKey($d)) { $v = $got[$d][$c]; for ($j = 0; $j -lt $n; $j++) { $out[$Keys[$j]].Add($(if ($v) { $v[$j] } else { $Missing })) }; if ($v) { $any = $true } }
      elseif ($a -and $at.ContainsKey($d)) { $i = $at[$d]; foreach ($k in $Keys) { $out[$k].Add($old0[$k][$i]) }; $any = $true }
      else { foreach ($k in $Keys) { $out[$k].Add($null) } }
    }
    if ($any) { $f = [ordered]@{ code = $c }; foreach ($k in $Keys) { $f[$k] = $out[$k] }; New-Row "$Kind-$c" $Kind $f }
  }
}
# Fails only when there is nothing to write: a day that cannot be fetched is asked for again with the next run
function Update-History {
  $warn = New-Object Collections.ArrayList; $was = Get-LastGood 'history'; $script:lastGood.Remove('macro'); $near = Get-LastGood 'macro'   # the one this run has just written
  $bars = Read-Bars 'tw'; if (-not $bars -or -not $bars['bench']) { throw 'the list of sessions is missing' }
  $year = [int[]]@($bars['bench'].d | Select-Object -Last $yearDays)
  $rows = @(Join-Year 'chip' $chipKeys $year $was $near { param($d) Read-ChipDay $d } 0 $warn) + @(Join-Year 'margin' $marginKeys $year $was $near { param($d) Read-MarginDay $d } $null $warn)
  $count = @{}; $asOf = 0; foreach ($r in $rows) { if ($r.kind -eq 'days') { $count[$r.symbol] = $r.d.Count; $asOf = [Math]::Max($asOf, [int]$r.d[-1]) } }
  if (-not $count['days-chip']) { throw 'no day could be read' }
  if ($count['days-chip'] -lt $year.Count -or $count['days-margin'] -lt $year.Count) { [void]$warn.Add("$([int]$count['days-chip']) days of institutions and $([int]$count['days-margin']) of margin, $($year.Count) wanted") }
  # Lists of whole numbers are joined directly: one call for each of 200,000 numbers would take half a minute
  $lines = foreach ($r in $rows) {
    '{' + (@(foreach ($k in $r.Keys) { $v = $r[$k]; '"' + $k + '":' + $(if ($v -is [string]) { ConvertTo-JsonText $v } else { '[' + (@(foreach ($x in $v) { if ($null -eq $x) { 'null' } else { [string]$x } }) -join ',') + ']' }) }) -join ',') + '}'
  }
  $meta = '{"label":' + (ConvertTo-JsonText '台股籌碼紀錄') + ',"value":' + (ConvertTo-JsonText '證交所與櫃買中心的三大法人買賣超、融資融券餘額，單位是張，最多一年') + '}'
  $text = '{"rows":[' + "`n" + ($lines -join ",`n") + "`n" + '],"meta":[' + $meta + ']}'; [void]($text | ConvertFrom-Json)
  $path = Join-Path $OutDir 'history.json'; [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $false))
  [ordered]@{ ok = $true; asOf = $asOf; rows = $rows.Count; file = $path; bytes = (Get-Item $path).Length; sha256 = (Get-FileHash $path -Algorithm SHA256).Hash.ToLower(); warnings = @($warn) }
}

# ---------- Ex-dividend days ----------
# Prices are adjusted for new shares but not for cash, so the page has to say where a gap comes from. "ref" is the exchange's reference price of that morning.
function New-Dividends([string]$Market, $Map) {
  $all = @($Map.Values | Where-Object { $_ } | Sort-Object { $_.code }, { $_.day }); $o = [ordered]@{ market = $Market }
  foreach ($k in 'code', 'day', 'type', 'cash', 'ref') { $o[$k] = @(foreach ($x in $all) { $x[$k] }) }; New-Row "dividend-$Market" 'dividend' $o
}
function Get-MacroDividends {
  $pool = Get-PoolCodes; $map = @{}; $tz = $now.ToOffset([TimeSpan]::FromHours(8)); $from = $tz.AddDays(-380).ToString('yyyyMMdd', $inv); $to = $tz.ToString('yyyyMMdd', $inv)
  $put = { param($Code, $Day, $Type, $Cash, $Ref) $c = ([string]$Code).Trim(); if ($c -match $share) { $map["$c $Day"] = @{ code = $c; day = [int]$Day; type = ([string]$Type).Trim() -replace '^除', ''; cash = $(if ($Cash -gt 0) { $Cash } else { $null }); ref = $(if ($Ref -gt 0) { $Ref } else { $null }) } } }
  # Announced days first: once a day has come, the entry with its reference price takes the place of the announcement
  foreach ($x in (Get-Items 'https://openapi.twse.com.tw/v1/exchangeReport/TWT48U_ALL' 3000)) { & $put $x.Code (ConvertFrom-RocDate $x.Date) $x.Exdividend (ConvertTo-Num $x.CashDividend) 0 }
  foreach ($x in (Get-Items 'https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost' 3000)) { & $put $x.SecuritiesCompanyCode (ConvertFrom-RocDate $x.ExRrightsExDividendDate) $x.ExRrightsExDividend (ConvertTo-Num $x.CashDividend) 0 }
  $a = Get-Json "https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=$from&endDate=$to&response=json" 5000; if ($a.stat -ne 'OK' -or @($a.data).Count -lt 100) { throw 'no list of past ex-dividend days from TWSE' }
  foreach ($x in $a.data) { & $put $x[1] (ConvertFrom-RocDate $x[0]) $x[6] $(if ($x[6] -eq '息') { ConvertTo-Num $x[5] } else { 0 }) (ConvertTo-Num $x[4]) }
  $b = (Get-Json "https://www.tpex.org.tw/www/zh-tw/bulletin/exDailyQ?startDate=$(Format-Slash $from)&endDate=$(Format-Slash $to)&response=json" 5000).tables[0]; if (@($b.data).Count -lt 100) { throw 'no list of past ex-dividend days from TPEx' }
  foreach ($x in $b.data) { & $put $x[1] (ConvertFrom-RocDate $x[0]) $x[8] (ConvertTo-Num $x[6]) (ConvertTo-Num $x[4]) }
  $script:facts.dividends = $map; $mine = @{}; foreach ($k in $map.Keys) { if ($pool.ContainsKey($map[$k].code)) { $mine[$k] = $map[$k] } }; New-Dividends 'tw' $mine
}
# US dividends come along with the daily bars (Update-Us) and the next day with the ratings (Update-Ratings), so nothing is fetched here
function Get-MacroUsDividends {
  if (-not $script:divs.Count) { throw 'neither the US bars nor the ratings were read in this run' }
  $map = @{}; $from = $now.AddDays(-380).ToString('yyyyMMdd', $inv)
  foreach ($q in (Get-Pool 'us')) {
    $c = $q.code; if ($script:exNext[$c]) { $map["$c $($script:exNext[$c])"] = @{ code = $c; day = [int]$script:exNext[$c]; type = '息'; cash = $null; ref = $null } }
    foreach ($x in $script:divs[$c]) { if ($x -and $x.day -ge $from) { $map["$c $($x.day)"] = @{ code = $c; day = [int]$x.day; type = '息'; cash = $x.cash; ref = $null } } }
  }
  New-Dividends 'us' $map
}

# ---------- Fundamentals (Taiwan) ----------
# The sources have every company. The rows are written for the pool; what was read stays in $script:facts for wide.ps1.
# One row per stock that grows with every publication, because the sources only show the latest one. $New holds what was read: code -> period -> values.
function Join-Stocks([string]$Kind, [string[]]$Keys, $New, [int]$Keep) {
  foreach ($q in (Get-Pool 'tw')) {
    $had = $old["$Kind-$($q.code)"]; $add = $New[$q.code]; if (-not $add) { if (-not $had) { continue }; $add = @{} }
    $f = Join-Days $had $Keys $add $Keep; $f.Insert(0, 'code', $q.code); New-Row "$Kind-$($q.code)" $Kind $f
  }
}
# A number, or null where the source leaves a blank, "--" or "N/A". An if without an else would leave the null out of a list and move the values after it to the wrong stock.
function ConvertTo-Known($s) { if (([string]$s).Trim() -match '^-?[\d,]*\.?\d+$') { ConvertTo-Num $s } else { $null } }
$share = '^[1-9]\d{3}$'   # the code of an ordinary share
function Get-PoolCodes { $pool = @{}; foreach ($q in (Get-Pool 'tw')) { $pool[$q.code] = 1 }; if (-not $pool.Count) { throw 'no stock list' }; $pool }

# Monthly revenue in NT$1,000. Early in a month only some companies have reported, so every line goes by its own month.
# The line also names the month before and the same month last year; these fill gaps and never replace what is there.
function Get-MacroRevenue {
  [void](Get-PoolCodes); $new = @{}
  foreach ($url in 'https://openapi.twse.com.tw/v1/opendata/t187ap05_L', 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O') {
    $n = 0
    foreach ($x in (Get-Items $url 3000)) {
      $n++; $c = ([string]$x.'公司代號').Trim(); $m = [string]$x.'資料年月'; if ($c -notmatch $share -or $m -notmatch '^\d{5}$') { continue }
      $month = [DateTime]::new([int]$m.Substring(0, 3) + 1911, [int]$m.Substring(3), 1); $now0 = ConvertTo-Known $x.'營業收入-當月營收'; if ($null -eq $now0) { continue }
      $ytd = ConvertTo-Known $x.'累計營業收入-前期比較增減(%)'; $was = @(if ($old["revenue-$c"]) { $old["revenue-$c"].d })
      $add = @{ $month.ToString('yyyyMM', $inv) = [ordered]@{ v = $now0; ytd = $(if ($null -eq $ytd) { $null } else { [Math]::Round($ytd, 2) }) } }
      foreach ($p in @(@(-1, '營業收入-上月營收'), @(-12, '營業收入-去年當月營收'))) {
        $d = $month.AddMonths($p[0]).ToString('yyyyMM', $inv); $v = ConvertTo-Known $x.($p[1]); if ($null -ne $v -and $was -notcontains [int]$d) { $add[$d] = [ordered]@{ v = $v; ytd = $null } }
      }
      $new[$c] = $add
    }
    if (-not $n) { throw "no revenue from $url" }
  }
  $script:facts.revenue = $new; Join-Stocks 'revenue' @('v', 'ytd') $new 25
}
# Price-earnings, yield and price-book of the last session, as the exchanges work them out. A company with a loss has no price-earnings ratio.
function Get-MacroValue {
  $pool = Get-PoolCodes; $map = @{}; $day = 0
  foreach ($q in @(@('https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL', 'Code', 'PEratio', 'DividendYield', 'PBratio'), @('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis', 'SecuritiesCompanyCode', 'PriceEarningRatio', 'YieldRatio', 'PriceBookRatio'))) {
    $n = 0
    foreach ($x in (Get-Items $q[0] 3000)) {
      $n++; $c = ([string]$x.($q[1])).Trim(); if ($c -notmatch $share) { continue }; $day = [Math]::Max($day, [int](ConvertFrom-RocDate $x.Date))
      $pe = ConvertTo-Known $x.($q[2]); $map[$c] = @{ pe = $(if ($pe -gt 0) { $pe } else { $null }); yield = ConvertTo-Known $x.($q[3]); pb = ConvertTo-Known $x.($q[4]) }
    }
    if (-not $n) { throw "no ratios from $($q[0])" }
  }
  $script:facts.value = @{ day = $day; map = $map }; $codes = @($map.get_Keys() | Where-Object { $pool.ContainsKey($_) } | Sort-Object); $o = [ordered]@{ market = 'tw'; day = $day; code = $codes }; foreach ($k in 'pe', 'yield', 'pb') { $o[$k] = @(foreach ($c in $codes) { $map[$c][$k] }) }; New-Row 'value-tw' 'value' $o
}
# Earnings per share from the start of the year to the end of that quarter (20263 is the first three quarters of 2026), and the operating margin. Banks and insurers report no operating profit.
function Get-MacroEps {
  [void](Get-PoolCodes); $new = @{}
  foreach ($q in @(@('https://openapi.twse.com.tw/v1/opendata/t187ap14_L', '公司代號', '年度', '基本每股盈餘(元)'), @('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap14_O', 'SecuritiesCompanyCode', 'Year', '基本每股盈餘'))) {
    $n = 0
    foreach ($x in (Get-Items $q[0] 3000)) {
      $n++; $c = ([string]$x.($q[1])).Trim(); $v = ConvertTo-Known $x.($q[3]); if ($c -notmatch $share -or $null -eq $v) { continue }
      $sales = ConvertTo-Known $x.'營業收入'; $gain = ConvertTo-Known $x.'營業利益'
      $new[$c] = @{ "$([int]$x.($q[2]) + 1911)$([int]$x.'季別')" = [ordered]@{ v = $v; margin = $(if ($sales -gt 0 -and $null -ne $gain) { [Math]::Round(100 * $gain / $sales, 2) } else { $null }) } }
    }
    if (-not $n) { throw "no earnings from $($q[0])" }
  }
  $script:facts.eps = $new; Join-Stocks 'eps' @('v', 'margin') $new 9
}
# Who holds the shares, once a week: the part held in accounts with more than 400 lots and with more than 1,000 lots, and the number of accounts
function Get-MacroHolders {
  $pool = Get-PoolCodes; $sum = @{}
  foreach ($line in (Get-Text 'https://opendata.tdcc.com.tw/getOD.ashx?id=1-5' 5000).Split("`n")) {
    $v = $line.Split(','); if ($v.Count -lt 6) { continue }; $c = $v[1].Trim(); if ($c -notmatch $share) { continue }
    $x = $sum[$c]; if (-not $x) { $x = $sum[$c] = @{ day = $v[0].Trim(); big = 0.0; top = $null; n = $null } }; $level = [int]$v[2]
    if ($level -ge 12 -and $level -le 15) { $x.big += ConvertTo-Num $v[5]; if ($level -eq 15) { $x.top = ConvertTo-Num $v[5] } } elseif ($level -eq 17) { $x.n = ConvertTo-Num $v[3] }
  }
  $new = @{}; foreach ($c in $sum.Keys) { $x = $sum[$c]; if ($null -ne $x.n -and $null -ne $x.top -and $x.day -match '^\d{8}$') { $new[$c] = @{ $x.day = [ordered]@{ big = [Math]::Round($x.big, 2); top = $x.top; n = $x.n } } } }
  $n = @($pool.get_Keys() | Where-Object { $new.ContainsKey($_) }).Count; if ($n -lt $pool.Count / 2) { throw "holders of only $n of $($pool.Count) stocks" }
  $script:facts.holders = $new
  Join-Stocks 'holders' @('big', 'top', 'n') $new 26
}

# ---------- Record of the candidates ----------
# Score, setup and candidate of one stock, the same rules as rate() in site/model-engine.js: a change there has to be made here too (test-update.ps1 notices).
# In C# because the loops run about 400 times for each of 430 stocks. Nothing newer than C# 5: Windows PowerShell compiles it as well.
$setups = '無明確型態', '過熱', '空頭走勢', '帶量突破', '拉回月線', '多頭續強', '低檔轉強'
if (-not ('SwingScore' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
public static class SwingScore {
  static double[] Sma(double[] a, int n, int last) {
    var o = new double[last + 1]; double s = 0;
    for (int i = 0; i <= last; i++) { s += a[i]; if (i >= n) s -= a[i - n]; o[i] = i >= n - 1 ? s / n : double.NaN; }
    return o;
  }
  static double At(int[] d, double[] c, int day) {
    int lo = 0, hi = d.Length - 1, at = -1;
    while (lo <= hi) { int m = (lo + hi) >> 1; if (d[m] <= day) { at = m; lo = m + 1; } else hi = m - 1; }
    return at < 0 ? double.NaN : c[at];
  }
  static double Excess(int[] d, double[] c, int[] bd, double[] bc, int i, int n) {
    if (i < n) return double.NaN;
    double p = At(bd, bc, d[i]), q = At(bd, bc, d[i - n]);
    return p > 0 && q > 0 ? 100 * (c[i] / c[i - n] - p / q) : double.NaN;
  }
  static readonly int[] Worth = { 8, 8, 8, 8, 8, 10, 5, 5, 5, 7, 8, 8, 12, -15 };
  // 0 score, 1 number of the setup, 2 whether it is a candidate (1), then for wide.ps1: 3 the rules that are met, one bit each, 4 RSI, 5 K, 6 D, 7 volume of 5 days to that of 20,
  // 8 and 9 percentage points ahead of the index in 20 and 60 days, 10 and 11 high and low of 20 days, 12 and 13 averages of 20 and 60 days, 14 ATR, 15 and 16 change of a day and of 20 days in percent.
  // NaN is unknown. null when there are too few bars.
  public static double[] Rate(int[] d, double[] h, double[] l, double[] c, double[] v, int[] bd, double[] bc, int i) {
    if (i < 70) return null;
    double[] m5 = Sma(c, 5, i), m10 = Sma(c, 10, i), m20 = Sma(c, 20, i), m60 = Sma(c, 60, i), v5 = Sma(v, 5, i), v20 = Sma(v, 20, i);
    double e12 = 0, e26 = 0, dif = 0, dea = 0, g = 0, b = 0, tr = 0, K = 50, D = 50;
    for (int j = 0; j <= i; j++) {
      e12 = j > 0 ? e12 + 2.0 / 13 * (c[j] - e12) : c[j]; e26 = j > 0 ? e26 + 2.0 / 27 * (c[j] - e26) : c[j];
      dif = e12 - e26; dea = j > 0 ? dea + 2.0 / 10 * (dif - dea) : dif;
      if (j > 0) {
        double up1 = Math.Max(c[j] - c[j - 1], 0), dn1 = Math.Max(c[j - 1] - c[j], 0), t = Math.Max(h[j] - l[j], Math.Max(Math.Abs(h[j] - c[j - 1]), Math.Abs(l[j] - c[j - 1])));
        if (j <= 14) { g += up1 / 14; b += dn1 / 14; tr += t / 14; } else { g = (g * 13 + up1) / 14; b = (b * 13 + dn1) / 14; tr = (tr * 13 + t) / 14; }
      }
      if (j >= 8) {
        double hi = double.NegativeInfinity, lo = double.PositiveInfinity;
        for (int k = j - 8; k <= j; k++) { if (h[k] > hi) hi = h[k]; if (l[k] < lo) lo = l[k]; }
        K = (2 * K + (hi == lo ? 50 : 100 * (c[j] - lo) / (hi - lo))) / 3; D = (2 * D + K) / 3;
      }
    }
    double px = c[i], atr = tr, rsi = g + b == 0 ? 50 : 100 * g / (g + b);
    if (!(atr > 0)) return null;
    double up = 0, dn = 0, prevHigh = double.NegativeInfinity;
    for (int j = i - 19; j <= i; j++) { if (c[j] > c[j - 1]) up += v[j]; else if (c[j] < c[j - 1]) dn += v[j]; }
    for (int j = i - 22; j <= i - 3; j++) if (h[j] > prevHigh) prevHigh = h[j];
    double hi20 = double.NegativeInfinity, lo20 = double.PositiveInfinity;
    for (int j = i - 19; j <= i; j++) { if (h[j] > hi20) hi20 = h[j]; if (l[j] < lo20) lo20 = l[j]; }
    double stretch = (px - m20[i]) / atr, volr = v20[i] != 0 ? v5[i] / v20[i] : double.NaN, rs20 = Excess(d, c, bd, bc, i, 20), rs60 = Excess(d, c, bd, bc, i, 60); bool hot = stretch > 3 || rsi > 80;
    bool[] met = {
      px > m20[i], m5[i] > m10[i] && m10[i] > m20[i], m20[i] > m60[i], m20[i] > m20[i - 5], m60[i] > m60[i - 10], rsi >= 50 && rsi <= 70, dif - dea > 0, dif > 0, K > D,
      volr >= 1, up > dn, rs20 > 0, rs60 > 0, hot
    };
    int s = 0, bits = 0;
    for (int j = 0; j < met.Length; j++) if (met[j]) { s += Worth[j]; bits |= 1 << j; }
    bool trend = px > m60[i] && m20[i] > m60[i] && m60[i] > m60[i - 10], crossed = m5[i] > m20[i] && m5[i - 5] <= m20[i - 5], burst = false;
    for (int j = i - 2; j <= i; j++) if (c[j] > prevHigh && v[j] >= 1.3 * v20[j]) burst = true;
    int setup = 0;
    if (hot) setup = 1;
    else if (px < m20[i] && m20[i] < m60[i]) setup = 2;
    else if (burst && px > prevHigh && px > m20[i]) setup = 3;
    else if (trend && px >= m20[i] && Math.Min(l[i], Math.Min(l[i - 1], l[i - 2])) <= m20[i] + 0.5 * atr) setup = 4;
    else if (trend && m5[i] > m10[i] && m10[i] > m20[i]) setup = 5;
    else if (crossed && px > m20[i]) setup = 6;
    s = Math.Max(0, s);
    return new double[] { s, setup, s >= 70 && setup >= 3 && setup <= 5 ? 1 : 0, bits, rsi, K, D, volr, rs20, rs60, hi20, lo20, m20[i], m60[i], atr, 100 * (px / c[i - 1] - 1), 100 * (px / c[i - 20] - 1) };
  }
}
'@
}
# The newest file of a market: this run's, or the last good one when the market failed today
function Read-Bars([string]$Market) {
  $p = Join-Path $OutDir "$Market.json"; if (-not (Test-Path $p)) { $p = Join-Path (Join-Path $OutDir 'last-good') "$Market.json" }; if (-not (Test-Path $p)) { return }
  $map = [ordered]@{}; foreach ($r in ([IO.File]::ReadAllText($p, [Text.Encoding]::UTF8) | ConvertFrom-Json).rows) {
    $x = @{ row = $r; d = [int[]]$r.d; c = [double[]]$r.c }; if ($r.bench) { $map['bench'] = $x }; if ($r.board -ne 'index') { $map[[string]$r.symbol] = $x }
  }
  $map
}
# Bars of names that have left the pool since they were a candidate. Leaving them out would only count the ones that kept trading well.
function Read-Gone([string]$Market, $Names) {
  $url = @{}; foreach ($c in $Names.Keys) { $url[$c] = if ($Market -eq 'crypto') { "https://data-api.binance.vision/api/v3/klines?symbol=$([Uri]::EscapeDataString($c))USDT&interval=1d&limit=60" } else { Get-YahooUrl (Get-YahooName $Market $c $Names[$c]) } }
  $got = if ($url.Count) { Get-Batch @($url.Values) 4 } else { @{} }; $out = @{}
  foreach ($c in $url.Keys) {
    try {
      if (-not $got.ContainsKey($url[$c])) { continue }; $j = $got[$url[$c]] | ConvertFrom-Json
      if ($Market -eq 'crypto') { $out[$c] = @{ d = [int[]]@($j | ForEach-Object { [DateTimeOffset]::FromUnixTimeMilliseconds([long]$_[0]).ToString('yyyyMMdd', $inv) }); c = [double[]]@($j | ForEach-Object { [double]::Parse([string]$_[4], $inv) }) } }
      else { $b = (ConvertFrom-Yahoo $j $now).bars; $out[$c] = @{ d = [int[]]$b.d.ToArray(); c = [double[]]@($b.c | ForEach-Object { [double]::Parse($_, $inv) }) } }
    } catch {}
  }
  $out
}
# Change in percent from the close of one day to the last close up to another day; nothing when the first day is missing
function Get-Move($Bars, [int]$From, [int]$To) {
  if (-not $Bars) { return $null }; $i = [Array]::BinarySearch($Bars.d, $From); if ($i -lt 0) { return $null }
  $j = [Array]::BinarySearch($Bars.d, $To); if ($j -lt 0) { $j = -bnot $j; $j-- }; if ($j -ge $i -and $Bars.c[$i] -gt 0) { [Math]::Round(100 * ($Bars.c[$j] / $Bars.c[$i] - 1), 2) } else { $null }
}
# A row of the last good file in the form New-Row makes
function Copy-Row($Row) { $o = [ordered]@{}; foreach ($p in $Row.PSObject.Properties) { $o[$p.Name] = $p.Value }; $o }
$holds = 5, 10, 20; $pickDays = 26   # sessions after which a list is judged, and for how many the names are kept
# Notes today's candidates of every market and works out how earlier lists did. "picks" holds the names of one day, "track" one line a day for good.
# The lists are never filled in backwards: a list made today for an earlier day would be drawn from today's pool.
function Get-MacroPicks {
  $any = $false
  foreach ($m in 'tw', 'us', 'crypto') {
    $all = Read-Bars $m; $was = @($old.Values | Where-Object { $_.kind -eq 'picks' -and $_.market -eq $m }); $log = $old["track-$m"]
    if (-not $all -or -not $all['bench']) { foreach ($r in @($was) + @($log)) { if ($r) { Copy-Row $r } }; continue }
    $any = $true; $b = $all['bench']; $n = $b.d.Count; $today = $b.d[$n - 1]; $list = @()
    foreach ($s in $all.Keys) {
      $x = $all[$s]; if ($s -eq 'bench' -or $x.row.board -eq 'index' -or $x.d.Count -lt 71 -or $x.d[$x.d.Count - 1] -ne $today) { continue }
      $q = [SwingScore]::Rate($x.d, [double[]]$x.row.h, [double[]]$x.row.l, $x.c, [double[]]$x.row.v, $b.d, $b.c, $x.d.Count - 1)
      if ($q -and $q[2]) { $list += @{ code = $s; name = [string]$x.row.name; otc = [int]($x.row.board -eq 'tpex'); setup = $setups[[int]$q[1]]; score = $q[0]; close = $x.c[$x.c.Count - 1] } }
    }
    $list = @($list | Sort-Object { -$_.score }, { $_.code }); $days = [ordered]@{}
    foreach ($r in ($was | Sort-Object { [int]$_.day })) { if ([int]$r.day -ge $b.d[[Math]::Max(0, $n - $pickDays)]) { $o = Copy-Row $r; foreach ($k in 'symbol', 'kind', 'part', 'got') { $o.Remove($k) }; $days[[string]$r.day] = $o } }
    $o = [ordered]@{ market = $m; day = $today }; foreach ($k in 'code', 'name', 'otc', 'setup', 'score', 'close') { $o[$k] = @(foreach ($x in $list) { $x[$k] }) }; $days[[string]$today] = $o
    # What is due now and which names have to be looked up elsewhere
    $due = @(foreach ($k in $days.Keys) { $i = [Array]::BinarySearch($b.d, [int]$k); if ($i -ge 0) { foreach ($h in $holds) { if ($i + $h -lt $n -and -not $days[$k].Contains("r$h")) { @{ key = $k; at = $i; hold = $h } } } } })
    $gone = @{}; foreach ($q in $due) { $o = $days[$q.key]; for ($i = 0; $i -lt @($o.code).Count; $i++) { $c = [string]@($o.code)[$i]; if (-not $all.Contains($c)) { $gone[$c] = [bool]@($o.otc)[$i] } } }
    $more = Read-Gone $m $gone
    foreach ($q in $due) {
      $o = $days[$q.key]; $from = $b.d[$q.at]; $to = $b.d[$q.at + $q.hold]; $r = @(foreach ($c in $o.code) { $v = Get-Move $(if ($all.Contains([string]$c)) { $all[[string]$c] } else { $more[[string]$c] }) $from $to; if ($null -eq $v) { [double]::NaN } else { $v } })
      # A price that cannot be found is asked for again on the next sessions, then the list is judged without it
      $lost = @($r | Where-Object { [double]::IsNaN($_) }).Count; if ($lost -and $n - 1 - ($q.at + $q.hold) -lt 3) { continue }
      $o["r$($q.hold)"] = @(foreach ($v in $r) { if ([double]::IsNaN($v)) { $null } else { $v } }); $o["b$($q.hold)"] = Get-Move $b $from $to
    }
    $keys = @('n') + @(foreach ($h in $holds) { "a$h", "b$h", "w$h", "k$h" }); $new = @{}
    foreach ($k in $days.Keys) {
      $o = $days[$k]; $x = [ordered]@{ n = @($o.code).Count }
      foreach ($h in $holds) { $v = @($o["r$h"] | Where-Object { $null -ne $_ }); $x["b$h"] = $o["b$h"]; $x["k$h"] = $v.Count; $x["a$h"] = $x["w$h"] = $null; if ($v.Count) { $x["a$h"] = [Math]::Round(($v | Measure-Object -Average).Average, 2); $x["w$h"] = @($v | Where-Object { $_ -gt 0 }).Count } }
      $new[$k] = $x
    }
    foreach ($k in $days.Keys) { New-Row "picks-$m-$k" 'picks' $days[$k] }
    $f = Join-Days $log $keys $new 750; $f.Insert(0, 'market', $m); New-Row "track-$m" 'track' $f
  }
  if (-not $any) { throw 'no bars of any market' }
}
