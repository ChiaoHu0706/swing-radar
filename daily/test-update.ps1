# Replays bad answers against market-update.ps1 without touching the network (one refused local port aside).
# Usage: test-update.ps1 -Data <folder with tw.json and us.json from a good run>
param([Parameter(Mandatory)][string]$Data)
$work = Join-Path ([IO.Path]::GetTempPath()) ('market-test-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)); New-Item -ItemType Directory (Join-Path $work 'last-good') -Force | Out-Null
. (Join-Path $PSScriptRoot 'market-update.ps1') -OutDir $work -LoadOnly
$Data = (Resolve-Path $Data).Path; $bad = 0
function Test-That([string]$Name, [bool]$Ok, [string]$Note = '') { if (-not $Ok) { $script:bad++ }; '{0}  {1}{2}' -f $(if ($Ok) { 'ok  ' } else { 'FAIL' }), $Name, $(if ($Note) { "  [$Note]" }) }
function Read-Items([string]$Market) {
  $j = [IO.File]::ReadAllText((Join-Path $Data "$Market.json"), [Text.Encoding]::UTF8) | ConvertFrom-Json
  foreach ($r in $j.rows) {
    $l = New-Bars; foreach ($k in 'd', 'o', 'h', 'l', 'c', 'v') { foreach ($x in $r.$k) { $l[$k].Add([string]::Format($inv, '{0}', $x)) } }
    $m = [ordered]@{}; foreach ($p in $r.PSObject.Properties) { if ($p.Name.Length -gt 1) { $m[$p.Name] = $p.Value } }; @{ meta = $m; bars = $l }
  }
}
function Copy-Items($Items) { foreach ($i in $Items) { $l = @{}; foreach ($k in 'd', 'o', 'h', 'l', 'c', 'v') { $l[$k] = New-Object Collections.Generic.List[string] (, [string[]]$i.bars[$k].ToArray()) }; $m = [ordered]@{}; foreach ($k in $i.meta.Keys) { $m[$k] = $i.meta[$k] }; @{ meta = $m; bars = $l } } }
function Save-Try($Items, $Rule) { $w = New-Object Collections.ArrayList; try { $r = Save-Market 'tw' $Items @(, @('t', 't')) $Rule $w; @{ ok = $true; warn = $w -join ' | '; r = $r } } catch { @{ ok = $false; why = $_.Exception.Message } } }

$tw = @(Read-Items 'tw'); $n = $tw.Count - 1; $asOf = Get-Last $tw[0].bars 'd'; $prev = $tw[0].bars.d[$tw[0].bars.d.Count - 2]
$rule = { @{ minRows = 150; maxAgeDays = 400; want = $n; top = @('2330', '2317', '2454'); long = 0.9 } }
$r = Save-Try (Copy-Items $tw) (& $rule); Test-That 'good data is accepted' $r.ok "$($r.why)$($r.warn)"

$x = @(Copy-Items $tw); foreach ($i in $x | Select-Object -Skip 1) { $at = $i.bars.d.IndexOf($prev); if ($at -ge 0) { Remove-Bar $i.bars $at } }
$r = Save-Try $x (& $rule); Test-That 'a session missing before the last one is refused' (-not $r.ok) $r.why
$x = @(Copy-Items $tw); $at = $x[0].bars.d.IndexOf($prev); Remove-Bar $x[0].bars $at
$r = Save-Try $x (& $rule); Test-That 'a session missing from the index alone is refused' (-not $r.ok) $r.why
$x = @(Copy-Items $tw); $x = @($x[0..($x.Count - 32)])
$r = Save-Try $x (& $rule); Test-That '31 names without bars are refused' (-not $r.ok) $r.why
$x = @(Copy-Items $tw | Where-Object { $_.meta.symbol -ne '2454' })
$r = Save-Try $x (& $rule); Test-That 'one of the largest names missing is refused' (-not $r.ok) $r.why
$x = @(Copy-Items $tw); while ($x[0].bars.d.Count -gt 5) { Remove-Bar $x[0].bars 0 }
$r = Save-Try $x (& $rule); Test-That 'an index cut to five bars is refused' (-not $r.ok) $r.why
$x = @(Copy-Items $tw); foreach ($i in $x | Select-Object -Skip 1) { foreach ($k in 'd', 'o', 'h', 'l', 'c', 'v') { $i.bars[$k].RemoveRange(0, $i.bars[$k].Count - [Math]::Min(20, $i.bars[$k].Count)) } }
$r = Save-Try $x (& $rule); Test-That 'stocks cut to twenty bars are refused' (-not $r.ok) $r.why

# Gap filled from the last good file
Copy-Item (Join-Path $Data 'tw.json') (Join-Path (Join-Path $work 'last-good') 'tw.json'); $script:lastGood = @{}; Remove-Item (Join-Path $work 'tw.json') -Force -ErrorAction Ignore
$one = @(Copy-Items ($tw | Where-Object { $_.meta.symbol -eq '2330' }))[0]; $full = ($tw | Where-Object { $_.meta.symbol -eq '2330' }); Remove-Bar $one.bars ($one.bars.d.IndexOf($prev))
$recent = Get-Recent $tw[0].bars; $gaps = @(Get-Gaps $one.bars $recent); $done = Repair-Bars $one.bars $gaps (Get-LastGood 'tw')['2330']
Test-That 'a gap is filled from the last good file' ($gaps.Count -eq 1 -and $done -and ($one.bars.c -join ',') -eq ($full.bars.c -join ',') -and ($one.bars.v -join ',') -eq ($full.bars.v -join ',') -and ($one.bars.d -join ',') -eq ($full.bars.d -join ',')) "gaps $gaps"
$one = @(Copy-Items ($tw | Where-Object { $_.meta.symbol -eq '2330' }))[0]; Remove-Bar $one.bars ($one.bars.d.IndexOf($prev)); for ($i = 0; $i -lt $one.bars.c.Count; $i++) { $one.bars.c[$i] = Format-Price ([double]::Parse($one.bars.c[$i], $inv) / 2) }
Test-That 'a gap is left open when the history was rescaled since' (-not (Repair-Bars $one.bars @($prev) (Get-LastGood 'tw')['2330']))

# Invented bar on a closed day; a real halt on an open day stays
$l = New-Bars; Add-Bar $l '20261022' 10 11 9 10 500; Add-Bar $l '20261023' 10 10 10 10 0; Add-Bar $l '20261026' 10 10 10 10 0; Add-Bar $l '20261027' 10 12 10 11 700
$set = New-Object Collections.Generic.HashSet[string]; foreach ($d in '20261022', '20261026', '20261027') { [void]$set.Add($d) }; Remove-PhantomBar $l $set
Test-That 'an invented bar goes, a halted day stays' (($l.d -join ',') -eq '20261022,20261026,20261027')
Set-Bar $l '20261026' 1 2 1 2 9; Set-Bar $l '20261025' 3 3 3 3 $null
Test-That 'bars are overwritten and inserted in date order' (($l.d -join ',') -eq '20261022,20261025,20261026,20261027' -and $l.c[2] -eq '2' -and $l.v[1] -eq '0' -and $l.v[2] -eq '9')

# Ratings and splits. Clock: 2026-12-25. Split 8:1 on 2026-11-20.
$clock = [DateTimeOffset]::new(2026, 12, 25, 0, 0, 0, [TimeSpan]::Zero); $at = { param($y, $mo, $d) [DateTimeOffset]::new($y, $mo, $d, 12, 0, 0, [TimeSpan]::Zero).ToUnixTimeSeconds() }
$mk = { param($rows) (@{ quoteSummary = @{ result = @(@{ financialData = @{ recommendationKey = 'buy'; targetMeanPrice = @{ raw = 220 } }; recommendationTrend = @{ trend = @() }; upgradeDowngradeHistory = @{ history = $rows } }) } } | ConvertTo-Json -Depth 9) | ConvertFrom-Json }
$h = & $mk @(@{ firm = 'Old'; toGrade = 'Buy'; fromGrade = 'Buy'; action = 'main'; currentPriceTarget = 2400; priorPriceTarget = 1600; epochGradeDate = (& $at 2026 10 1) }, @{ firm = 'Across'; toGrade = 'Buy'; fromGrade = 'Buy'; action = 'main'; currentPriceTarget = 281; priorPriceTarget = 2250; epochGradeDate = (& $at 2026 12 1) }, @{ firm = 'New'; toGrade = 'Buy'; fromGrade = 'Buy'; action = 'main'; currentPriceTarget = 300; priorPriceTarget = 250; epochGradeDate = (& $at 2026 12 5) })
$sp = @(@{ day = '20261120'; ratio = 8.0 }); $c = (ConvertFrom-Ratings $h 87 $clock $sp $true).calls -join ' '
Test-That 'targets issued before a split are converted' ($c -match '"Old".*?300,200\]' -and $c -match '"Across".*?281,281\.25\]' -and $c -match '"New".*?300,250\]') $c
$c = (ConvertFrom-Ratings $h 87 $clock @() $false).calls -join ' '; Test-That 'unknown splits: far-off targets are left out' ($c -match '"Old".*?null,null\]' -and $c -match '"New".*?300,250\]') $c
$c = (ConvertFrom-Ratings $h 87 $clock @(@{ day = '20250601'; ratio = 8.0 }) $true).calls -join ' '; Test-That 'an old split leaves ordinary target changes alone' ($c -match '"New".*?300,250\]')

$w = & $mk @(@{ firm = 'Cowen'; toGrade = 'Buy'; fromGrade = 'Buy'; action = 'main'; currentPriceTarget = 430; priorPriceTarget = 540; epochGradeDate = (& $at 2026 10 23) }, @{ firm = 'Cowen'; toGrade = 'Buy'; fromGrade = 'Buy'; action = 'main'; currentPriceTarget = 540; priorPriceTarget = 500; epochGradeDate = (& $at 2026 7 20) }, @{ firm = 'Half'; toGrade = 'Hold'; fromGrade = 'Buy'; action = 'down'; currentPriceTarget = 100; priorPriceTarget = 200; epochGradeDate = (& $at 2026 12 1) }, @{ firm = 'Half'; toGrade = 'Buy'; fromGrade = 'Buy'; action = 'main'; currentPriceTarget = 200; priorPriceTarget = 200; epochGradeDate = (& $at 2026 11 1) })
$c = (ConvertFrom-Ratings $w 300 $clock @(@{ day = '20250224'; ratio = 1.323 }, @{ day = '20260601'; ratio = 2.0 }) $true).calls -join ' '
Test-That 'a previous target issued after the split stays as it was' ($c -match '"Cowen".*?430,540\]' -and $c -match '"Half".*?100,200\]') $c
$w = & $mk @(@{ firm = 'Rescaled'; toGrade = 'Buy'; fromGrade = 'Buy'; action = 'main'; currentPriceTarget = 100; priorPriceTarget = 163; epochGradeDate = (& $at 2026 12 17) }, @{ firm = 'Rescaled'; toGrade = 'Buy'; fromGrade = 'Buy'; action = 'main'; currentPriceTarget = 1300; priorPriceTarget = 1200; epochGradeDate = (& $at 2026 11 5) })
$c = (ConvertFrom-Ratings $w 300 $clock @(@{ day = '20261120'; ratio = 8.0 }) $true).calls -join ' '
Test-That 'a previous target Yahoo already converted is not converted twice' ($c -match '"Rescaled".*?100,163\]') $c
$w = & $mk @(@{ firm = 'Spin'; toGrade = 'Buy'; fromGrade = 'Buy'; action = 'main'; currentPriceTarget = 545; priorPriceTarget = 525; epochGradeDate = (& $at 2026 7 28) }, @{ firm = 'Spin'; toGrade = 'Buy'; fromGrade = 'Buy'; action = 'main'; currentPriceTarget = 525; priorPriceTarget = 500; epochGradeDate = (& $at 2026 4 13) })
$c = (ConvertFrom-Ratings $w 300 $clock @(@{ day = '20260701'; ratio = 1.057 }) $true).calls -join ' '
Test-That 'a previous target from before a spin-off is converted' ($c -match '"Spin".*?545,496\.68') $c

Test-That 'company names lose their legal form' ((((Get-PlainName 'The Charles Schwab Corporation'), (Get-PlainName 'Merck & Co., Inc.'), (Get-PlainName 'Eli Lilly and Company'), (Get-PlainName 'Medtronic plc'), (Get-PlainName 'Evergreen Marine Corporation (Taiwan) Ltd.')) -join '|') -eq 'Charles Schwab|Merck|Eli Lilly|Medtronic|Evergreen Marine')
Test-That 'coins keep about five digits' ((Format-Coin 1.07581) -eq '1.0758' -and (Format-Coin 47067.713) -eq '47067.71' -and (Format-Coin 23.4567) -eq '23.457')
$sw = [Diagnostics.Stopwatch]::StartNew(); $msg = ''; try { [void](Get-Batch @(1..12 | ForEach-Object { "http://127.0.0.1:9/$_" }) 12) } catch { $msg = $_.Exception.Message }
Test-That 'a host that refuses everything is given up on' ($msg -match 'answered only 0 of 12') "$msg, $([int]$sw.Elapsed.TotalSeconds)s"

# Fund lists that fail twice in a row, first without any stored list, then with an expired one
$weightFile = Join-Path $work 'index-weights.json'; function Read-Ssga { throw 'refused' }; function Read-Invesco { throw 'refused' }; $w = New-Object Collections.ArrayList
$msg = try { [void](Get-IndexWeights $w); $r = Get-IndexWeights $w; "$($r.Count) lists, $($r.dow.weights.Count) names" } catch { "threw $($_.Exception.Message)" }
Test-That 'fund lists that fail twice give a warning, not an error' ($msg -eq '3 lists, 0 names' -and $w.Count -eq 6) $msg
[IO.File]::WriteAllText($weightFile, '{"dow":{"weights":{"AAPL":60,"KEYS":40},"asOf":"x","got":"' + $now.AddDays(-3).ToString('yyyy-MM-ddTHH:mm:ssZ', $inv) + '"},"sox":{"weights":{"NVDA":9},"asOf":"y","got":"2020-01-01T00:00:00Z"}}')
$r = Get-IndexWeights $w; $kept = [IO.File]::ReadAllText($weightFile) | ConvertFrom-Json
Test-That 'a stored list is used however old it is, with a warning' ((@($r.dow.weights.get_Keys()) -join ',') -match 'KEYS' -and $r.dow.weights.Count -eq 2 -and $r.sox.weights.Count -eq 1 -and $kept.sox.weights.NVDA -eq 9 -and ($w -join ' ') -match 'sox members reused from 2020-01-01T00:00:00Z')

# Splits survive a day without the US market
$script:splits = @{ 'AVGO' = @(@{ day = '20260715'; ratio = 10.0 }); 'WDC' = @(@{ day = '20250224'; ratio = 1.323 }, @{ day = '20261001'; ratio = 2.0 }); 'MSFT' = @() }; Save-Splits; $script:splits = @{}; Read-Splits
Test-That 'splits are saved and read back' ($script:splits.Count -eq 3 -and $script:splits.WDC.Count -eq 2 -and $script:splits.WDC[0].ratio -eq 1.323 -and $script:splits.AVGO[0].day -eq '20260715' -and @($script:splits.MSFT).Count -eq 0)

# An old session Yahoo has lost, far outside the last ten; and a list older than what is already published
$script:lastGood = @{}; Remove-Item (Join-Path $work 'tw.json') -Force -ErrorAction Ignore
$one = @(Copy-Items $full)[0]; $far = $one.bars.d[$one.bars.d.Count - 40]; Remove-Bar $one.bars ($one.bars.d.IndexOf($far)); $holes = Get-Holes $one.bars $tw[0].bars; [void](Repair-Bars $one.bars $holes (Get-LastGood 'tw')['2330'])
Test-That 'a session lost long ago is filled as well' ($holes -contains $far -and ($one.bars.c -join ',') -eq ($full.bars.c -join ',')) "holes $holes"
$x = @(Copy-Items $tw); foreach ($i in $x) { Remove-After $i.bars $prev }
$r = Save-Try $x (& $rule); Test-That 'data older than the last good file is refused' (-not $r.ok -and $r.why -match 'older than') $r.why
# Names without an answer keep the row of the last good file, also when only the US listing is missing; one split lately does not
$script:closes = [ordered]@{ tw = [ordered]@{}; us = [ordered]@{} }; $script:otcCodes = @{}; $script:splits = @{}
foreach ($m in 'tw', 'us') { foreach ($q in ([IO.File]::ReadAllText((Join-Path $Data "$m.json"), [Text.Encoding]::UTF8) | ConvertFrom-Json).rows) { if ($q.board -ne 'index') { $script:closes[$m][[string]$q.symbol] = [double]$q.c[-1] } } }
Copy-Item (Join-Path $Data 'ratings.json') (Join-Path (Join-Path $work 'last-good') 'ratings.json')
function New-Client { $c = New-Object psobject; $c | Add-Member ScriptMethod GetAsync { @{ Result = 1 } }; $c | Add-Member ScriptMethod GetStringAsync { @{ Result = 'crumb' } }; $c | Add-Member ScriptMethod Dispose { }; $c }
function Get-Batch($Urls) { $o = @{}; foreach ($u in $Urls) { if ($u -notmatch '/(NVDA|AAPL|MSFT|TSM)\?') { $o[$u] = '{"quoteSummary":{"result":[{"financialData":{"recommendationKey":"hold","recommendationMean":{"raw":3},"numberOfAnalystOpinions":{"raw":1}},"recommendationTrend":{"trend":[]},"upgradeDowngradeHistory":{"history":[]}}]}}' } }; $o }
$script:splits['MSFT'] = @(@{ day = $now.AddDays(-2).ToString('yyyyMMdd', $inv); ratio = 2.0 })
$r = try { Update-Ratings } catch { @{ ok = $false; warnings = $_.Exception.Message } }
$old = @{}; foreach ($q in ([IO.File]::ReadAllText((Join-Path $Data 'ratings.json'), [Text.Encoding]::UTF8) | ConvertFrom-Json).rows) { $old["$($q.market) $($q.symbol)"] = $q }
$new = @{}; if ($r.ok) { foreach ($q in ([IO.File]::ReadAllText((Join-Path $work 'ratings.json'), [Text.Encoding]::UTF8) | ConvertFrom-Json).rows) { $new["$($q.market) $($q.symbol)"] = $q } }
Test-That 'ratings without an answer keep the last good row' ($r.ok -and $new['us NVDA'].calls.Count -eq $old['us NVDA'].calls.Count -and $new['us NVDA'].key -eq $old['us NVDA'].key -and $new['tw 2330'].calls.Count -eq $old['tw 2330'].calls.Count -and $old['tw 2330'].calls.Count -gt 0 -and -not $new.ContainsKey('us MSFT') -and $new['us AMZN'].key -eq 'hold') "$($r.warnings -join ' | ')"
$msg = & (Get-Process -Id $PID).Path -NoProfile -ExecutionPolicy Bypass -Command "try { & '$(Join-Path $PSScriptRoot 'market-update.ps1')' -OutDir '$work' -Only 'us, stocks' -LoadOnly } catch { `$_.Exception.Message }"
Test-That 'an unknown market name is an error' ($msg -match "not 'stocks'") $msg
# Cross-market figures (macro.ps1). Get-Text and Invoke-WebRequest are replaced, so the reading of the answers is the real one.
$real = @{ text = ${function:Get-Text}; now = $now; stamp = $stamp }; $answers = @{}
function Get-Text([string]$Url, [int]$WaitMs = 1000) { foreach ($k in $answers.Keys) { if ($Url -like "*$k*") { return $answers[$k] } }; throw "no answer for $Url" }
function Start-Sleep {}
$now = [DateTimeOffset]::new(2026, 12, 31, 18, 0, 0, [TimeSpan]::Zero); $stamp = '2026-12-31T18:00:00Z'; $old = [ordered]@{}
function Get-Why([scriptblock]$Do) { try { [void](& $Do); '' } catch { $_.Exception.Message } }

$day0 = [DateTimeOffset]::new(2026, 10, 1, 14, 30, 0, [TimeSpan]::Zero).ToUnixTimeSeconds(); $ts = 0..91 | ForEach-Object { $day0 + 86400 * $_ }; $cl = 0..91 | ForEach-Object { 5 + $_ / 1000 }
$chart = (@{ chart = @{ result = @(@{ meta = @{ gmtoffset = -18000; currentTradingPeriod = @{ regular = @{ start = $ts[91]; end = $ts[91] + 23400 } } }; timestamp = $ts; indicators = @{ quote = @(@{ high = $cl; low = $cl; close = $cl }) } }) } } | ConvertTo-Json -Depth 9) | ConvertFrom-Json
$y = ConvertFrom-YahooSeries $chart $now; $z = ConvertFrom-YahooSeries $chart $now.AddHours(6)
Test-That 'a session still open is left out of the yields' ($y.d[-1] -eq 20261230 -and $y.c[-1] -eq 5.09 -and $z.d[-1] -eq 20261231 -and $z.c[-1] -eq 5.091) "$($y.d[-1]) $($y.c[-1]) $($z.d[-1])"
$j = Join-Days ([pscustomobject]@{ d = @(20261229, 20261230); a = @(1, 2) }) @('a') @{ '20261231' = @{ a = 4 }; '20261230' = @{ a = 3 } } 2; $one = Join-Days $null @('a') @{ '20261231' = @{ a = 4 } } 9
Test-That 'days are merged, corrected and cut to length' (($j.d -join ',') -eq '20261230,20261231' -and ($j.a -join ',') -eq '3,4' -and (ConvertTo-RowJson $one) -eq '{"d":[20261231],"a":[4]}') (ConvertTo-RowJson $one)

$answers = @{ '/derivatives' = '[{"market":"Binance (Futures)","symbol":"BTCUSDT","contract_type":"perpetual","funding_rate":0.01,"open_interest":300},{"market":"OKX (Futures)","symbol":"BTC-USDT-SWAP","contract_type":"perpetual","funding_rate":-0.02,"open_interest":100},{"market":"Other","symbol":"BTCUSDT","contract_type":"perpetual","funding_rate":9,"open_interest":900}]' }
$r = @(Get-MacroFunding); Test-That 'funding rates are weighted by open interest' ($r.Count -eq 1 -and $r[0].rate -eq 0.0025 -and $r[0].oi -eq 400 -and $r[0].n -eq 2) (ConvertTo-RowJson $r)
$answers = @{ 'ff_calendar' = '[{"title":"Unemployment Claims","country":"USD","date":"2026-12-31T08:30:00-05:00","impact":"Low","forecast":"188K","previous":"181K"},{"title":"HPI m/m","country":"USD","date":"2026-12-29T09:00:00-05:00","impact":"Low","forecast":"","previous":""},{"title":"BOJ Policy Rate","country":"JPY","date":"2026-12-29T22:00:00-05:00","impact":"High","forecast":"","previous":""},{"title":"Retail Sales y/y","country":"JPY","date":"2026-12-27T18:50:00-05:00","impact":"Low","forecast":"","previous":""},{"title":"CPI y/y","country":"GBP","date":"2026-12-29T02:00:00-05:00","impact":"High","forecast":"","previous":""}]' }
$r = @(Get-MacroCalendar); Test-That 'the calendar keeps key US releases and has times in UTC' ((@($r | ForEach-Object { $_.title }) -join ',') -eq 'Unemployment Claims,BOJ Policy Rate' -and $r[0].at -eq '2026-12-31T13:30:00Z') (ConvertTo-RowJson $r)
$answers = @{ 'fomccalendars' = '<h4>2027 FOMC Meetings</h4><b>January</b> <i>26-27</i> <b>March</b> 16-17* <h4>2026 FOMC Meetings</h4> December 8-9*' }
$r = Get-MacroFomc; Test-That 'the next rate decision is the second day at two in the afternoon' ($r.at -eq '2027-01-27T19:00:00Z') $r.at

$flow = { param($total) '{"stat":"OK","date":"20261231","data":[["自營商(自行買賣)","1","1","100,000,000"],["自營商(避險)","1","1","-300,000,000"],["投信","1","1","500,000,000"],["外資及陸資(不含外資自營商)","1","1","-2,000,000,000"],["外資自營商","1","1","0"],["合計","1","1","' + $total + '"]]}' }
$script:sessions = @(20261231); $answers = @{ BFI82U = & $flow '-1,700,000,000' }; $r = Get-MacroFlows
Test-That 'both kinds of dealers count together' ($r.dealer[0] -eq -2 -and $r.trust[0] -eq 5 -and $r.foreign[0] -eq -20 -and $r.total[0] -eq -17) (ConvertTo-RowJson $r)
$answers = @{ BFI82U = & $flow '-9,700,000,000' }; $why = Get-Why { Get-MacroFlows }; Test-That 'flows that do not add up are refused' ($why -match 'do not add up') $why

# Stocks under disposition: both exchanges, their own ways to write a period and a number of minutes
$otc = '[{"SecuritiesCompanyCode":"8272","DispositionPeriod":"1151231~1160107","DisposalCondition":"(約每20分鐘撮合一次)"},{"SecuritiesCompanyCode":"53887","DispositionPeriod":"1151230~1160108","DisposalCondition":""}]'
$answers = @{ 'announcement/punish' = '[{"Code":"054455","DispositionPeriod":"115/12/29～116/01/05","Detail":""},{"Code":"5388","DispositionPeriod":"115/12/30～116/01/08","Detail":"（約每二分鐘撮合一次）"}]'; 'tpex_disposal' = $otc }
$r = Get-MacroDisposal; Test-That 'stocks under disposition are read from both exchanges, without warrants and bonds' ((ConvertTo-RowJson $r) -eq '{"symbol":"disposal","kind":"disposal","code":["5388","8272"],"from":[20261230,20261231],"to":[20270108,20270107],"every":[2,20]}') (ConvertTo-RowJson $r)
$answers = @{ 'announcement/punish' = '[{"Code":"","DispositionPeriod":"","Detail":""}]'; 'tpex_disposal' = '[]' }
$r = Get-MacroDisposal; Test-That 'no stock under disposition gives an empty list, not an error' ((ConvertTo-RowJson $r) -eq '{"symbol":"disposal","kind":"disposal","code":[],"from":[],"to":[],"every":[]}') (ConvertTo-RowJson $r)
$answers = @{ 'announcement/punish' = '[{"Code":"5388","DispositionPeriod":"115/12/30","Detail":""}]'; 'tpex_disposal' = '[]' }
$why = Get-Why { Get-MacroDisposal }; Test-That 'a period that cannot be read is an error' ($why -match "unexpected period '115/12/30' for 5388") $why
$got = @('每五分鐘', '每十分鐘', '每十五分鐘', '每二十分鐘', '每四十五分鐘', '每60分鐘', '人工撮合' | ForEach-Object { ConvertTo-Minutes $_ }) -join ','; Test-That 'minutes are read in both kinds of numerals' ($got -eq '5,10,15,20,45,60,0') $got

# The futures table in Big5; the first request ends on a day that is not out yet and is refused with a page of HTML
$latin = [Text.Encoding]::GetEncoding(28591); $asked = New-Object Collections.ArrayList
function Invoke-WebRequest { param($Uri, $Method, $Body, $ContentType, $UserAgent, [switch]$UseBasicParsing, $TimeoutSec)
  [void]$asked.Add($Body); $names = @{ dealer = 'A6DBC0E7B0D3'; trust = 'A7EBAB48'; foreign = 'A57EB8EAA4CEB3B0B8EA' }; $net = @{ dealer = '-3574'; trust = '100317'; foreign = '-102910' }
  $t = if ($asked.Count -eq 1) { '<html>' } else { "a,b,c`r`n" + (@(foreach ($k in 'dealer', 'trust', 'foreign') { $b = $names[$k]; $n = -join (0..($b.Length / 2 - 1) | ForEach-Object { [char][Convert]::ToInt32($b.Substring(2 * $_, 2), 16) }); "2026/12/30,x,$n,1,1,1,1,1,1,1,1,1,1,$($net[$k]),1" }) -join "`r`n") }
  [pscustomobject]@{ RawContentStream = New-Object IO.MemoryStream (, $latin.GetBytes($t)) } }
$script:sessions = @(20261230, 20261231); $r = Get-MacroFutures
Test-That 'futures positions are read, one day earlier when today is not out' ($r.foreign[0] -eq -102910 -and $r.trust[0] -eq 100317 -and $r.dealer[0] -eq -3574 -and $asked[1] -match 'queryEndDate=2026/12/30') (ConvertTo-RowJson $r)
Remove-Item function:Invoke-WebRequest

# A source that fails keeps its rows for a week; too many failures refuse the file
$names = 'Yahoo', 'Turnover', 'Flows', 'Futures', 'Otc', 'OtcFlows', 'Disposal', 'Coins', 'Cap', 'Fear', 'Funding', 'Sectors', 'Calendar', 'Fomc', 'Earnings', 'News'
foreach ($n in $names) { Set-Item "function:Get-Macro$n" ([scriptblock]::Create("New-Row 'r-$n' 'x' ([ordered]@{ v = 1 })")) }
$file = Join-Path (Join-Path $work 'last-good') 'macro.json'; $write = { param($got) [IO.File]::WriteAllText($file, '{"rows":[{"symbol":"kept","kind":"x","part":"fear","got":' + $got + ',"d":[20261225],"c":[19]}]}'); $script:lastGood = @{}; Remove-Item (Join-Path $work 'macro.json') -Force -ErrorAction Ignore }
${function:Get-MacroFear} = { throw 'down' }
& $write 20261226; $r = Update-Macro; $t = [IO.File]::ReadAllText((Join-Path $work 'macro.json')); Test-That 'a source that fails keeps its last rows' ($r.ok -and $r.rows -eq 16 -and $t -match '"symbol":"kept".*"got":20261226,"d":\[20261225\],"c":\[19\]' -and $r.warnings.Count -eq 1) "$($r.warnings)"
& $write 20261220; $r = Update-Macro; Test-That 'but not for longer than a week' ($r.ok -and $r.rows -eq 15) "$($r.rows) $($r.warnings)"
foreach ($n in $names[0..4]) { Set-Item "function:Get-Macro$n" { throw 'down' } }
& $write 20261226; $why = Get-Why { Update-Macro }; Test-That 'six failing sources refuse the file' ($why -match 'only 10 of 16' -and -not (Test-Path (Join-Path $work 'macro.json'))) $why
${function:Get-Text} = $real.text; $now = $real.now; $stamp = $real.stamp

Remove-Item $work -Recurse -Force
"$bad failed"; exit $bad
