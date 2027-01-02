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
# Cross-market figures (macro.ps1). Get-Text is replaced, so the reading of the answers is the real one.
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

# Open interest of futures: the open data has one day and every contract, the earlier days come from the last good file
$lot = { param($Name, $Who, $Long, $Short, $Net) '{"Date":"20261231","ContractCode":"' + $Name + '","Item":"' + $Who + '","TradingVolume(Net)":"1","OpenInterest(Long)":"' + $Long + '","OpenInterest(Short)":"' + $Short + '","OpenInterest(Net)":"' + $Net + '"}' }
$three = @((& $lot '臺股期貨' '自營商' 1495 5069 -3574), (& $lot '臺股期貨' '投信' 101000 683 100317), (& $lot '臺股期貨' '外資及陸資' 20000 122910 -102910), (& $lot '小型臺指期貨' '外資及陸資' 10 88 -78))
$old['futures'] = [pscustomobject]@{ d = @(20261229, 20261230); foreign = @(-101994, -104552); trust = @(101311, 100671); dealer = @(-4364, -3416) }
$answers = @{ FuturesContractsBytheDate = '[' + ($three -join ',') + ']' }; $r = Get-MacroFutures
Test-That 'futures positions of the day are added to the earlier ones, TAIEX futures only' ((ConvertTo-RowJson $r) -eq '{"symbol":"futures","kind":"days","d":[20261229,20261230,20261231],"foreign":[-101994,-104552,-102910],"trust":[101311,100671,100317],"dealer":[-4364,-3416,-3574]}') (ConvertTo-RowJson $r)
$answers = @{ FuturesContractsBytheDate = '[' + (& $lot '臺股期貨' '外資及陸資' 20000 122910 -102900) + ']' }; $why = Get-Why { Get-MacroFutures }; Test-That 'futures positions that do not add up are refused' ($why -match 'does not add up') $why
$answers = @{ FuturesContractsBytheDate = '[' + ($three[0, 2] -join ',') + ']' }; $why = Get-Why { Get-MacroFutures }; Test-That 'a day without all three investors is refused' ($why -eq 'no open interest') $why
$old = [ordered]@{}

# Institutions, margin, ex-dividend days and result dates per stock
$pool = { $script:closes = [ordered]@{ tw = [ordered]@{ '2330' = 1.0; '5347' = 1.0; '9999' = 1.0 }; us = [ordered]@{ AAPL = 1.0 } }; $script:otcCodes = @{ '5347' = 1 } }; & $pool; $old = [ordered]@{}
$cells = { param($n, $set) $a = @(0..($n - 1) | ForEach-Object { '0' }); foreach ($i in $set.Keys) { $a[$i] = $set[$i] }; '["' + ($a -join '","') + '"]' }
$t86 = { param($day, $total) '{"stat":"OK","date":"' + $day + '","data":[' + (& $cells 19 @{ 0 = '2330'; 4 = '-1,500,400'; 7 = '400'; 10 = '2,000,000'; 11 = '-499,600'; 18 = $total }) + ',' + (& $cells 19 @{ 0 = '00878'; 4 = '9,000' }) + ']}' }
$otcDay = { param($day) '{"tables":[{"date":"' + $day + '","data":[' + (& $cells 24 @{ 0 = '5347'; 10 = '3,000'; 13 = '-1,000'; 22 = '-400'; 23 = '1,600' }) + ']}]}' }
$script:sessions = @(20261230, 20261231); $answers = @{ 'T86`?date=20261230' = & $t86 '20261230' '400'; 'T86`?date=20261231' = & $t86 '20261231' '400'; 'dailyTrade*2026/12/30' = & $otcDay '115/12/30'; 'dailyTrade*2026/12/31' = & $otcDay '115/12/30' }
$got = @{}; foreach ($r in (Get-MacroChips)) { $got[$r.code] = $r }
Test-That 'net purchases are in lots, and a day counts once both exchanges have it' (($got['2330'].d -join ',') -eq '20261230' -and "$($got['2330'].foreign) $($got['2330'].trust) $($got['2330'].dealer)" -eq '-1500 2000 -500' -and "$($got['5347'].foreign) $($got['5347'].trust)" -eq '3 -1' -and "$($got['9999'].foreign)" -eq '0' -and $got.Count -eq 3) (ConvertTo-RowJson $got['2330'])
# PowerShell 7 writes the number -0.0 as -0, Windows PowerShell as 0: the type is what both can check
Test-That 'a sale of less than half a lot is 0 and not -0' ("$($got['5347'].dealer)" -eq '0' -and $got['5347'].dealer[0] -is [int]) (ConvertTo-RowJson $got['5347'])
$old = [ordered]@{ 'chip-2330' = [pscustomobject]@{ kind = 'chip'; code = '2330'; d = @(20261230); foreign = @(7); trust = @(8); dealer = @(9) } }; $answers = @{ 'T86`?date=20261231' = & $t86 '20261231' '400'; 'dailyTrade*2026/12/31' = & $otcDay '115/12/31' }
$r = @(Get-MacroChips | Where-Object { $_.code -eq '2330' })[0]; Test-That 'only the sessions still missing are asked for' (($r.d -join ',') -eq '20261230,20261231' -and ($r.foreign -join ',') -eq '7,-1500') (ConvertTo-RowJson $r)
$old = [ordered]@{}; $answers['T86`?date=20261231'] = & $t86 '20261231' '9,999'; $script:sessions = @(20261231); $script:dayMaps = @{}; $why = Get-Why { Get-MacroChips }; Test-That 'institutions that do not add up are refused' ($why -match 'institutions of 2330 on 20261231 do not add up') $why
$loan = { param($left) '{"stat":"OK","date":"20261231","tables":[{},{"data":[' + (& $cells 16 @{ 0 = '2330'; 2 = '100'; 3 = '40'; 4 = '10'; 5 = '1,000'; 6 = $left; 12 = '25' }) + ']}]}' }
$answers = @{ MI_MARGN = & $loan '1,050'; 'margin/balance' = '{"date":"20261231","tables":[{"data":[' + (& $cells 20 @{ 0 = '5347'; 2 = '50'; 3 = '5'; 4 = '3'; 5 = '2'; 6 = '50'; 14 = '1' }) + ']}]}' }
$r = @(Get-MacroMargin); Test-That 'margin balances are read, and a stock without margin trading gets no row' ((@($r | ForEach-Object { "$($_.code) $($_.long) $($_.short)" } | Sort-Object) -join ',') -eq '2330 1050 25,5347 50 1') (@($r | ForEach-Object { ConvertTo-RowJson $_ }) -join ' ')
$answers.MI_MARGN = & $loan '1,060'; $script:dayMaps = @{}; $why = Get-Why { Get-MacroMargin }; Test-That 'a margin balance that does not add up is refused' ($why -match 'margin balance of 2330') $why

# The year of the same figures: new days come from macro.json, older ones are fetched, known ones are kept, and what nobody knows is null
$near = [ordered]@{ 'chip-2330' = [pscustomobject]@{ kind = 'chip'; code = '2330'; d = @(20261230, 20261231); foreign = @(5, 6); trust = @(0, 1); dealer = @(2, -3) }; 'chip-5347' = [pscustomobject]@{ kind = 'chip'; code = '5347'; d = @(20261231); foreign = @(8); trust = @(8); dealer = @(8) } }
$was = [ordered]@{ 'days-chip' = [pscustomobject]@{ kind = 'days'; d = @(20261224, 20261228, 20261230) }; 'chip-2330' = [pscustomobject]@{ kind = 'chip'; code = '2330'; foreign = @(1, 2, 99); trust = @(1, 2, 99); dealer = @(1, 2, 99) } }
$asked = New-Object Collections.ArrayList; $read = { param($d) [void]$asked.Add($d); if ($d -eq '20261223') { return }; if ('20261222', '20261218', '20261217' -contains $d) { throw 'refused' }; @{ '2330' = @(3, 4, 5) } }
$w = New-Object Collections.ArrayList; $got = @{}; foreach ($r in (Join-Year 'chip' $chipKeys @(20261222, 20261223, 20261224, 20261228, 20261229, 20261230, 20261231) $was $near $read 0 $w)) { $got[$r.symbol] = ConvertTo-RowJson $r }
Test-That 'the year of figures: a missing day is asked for once, newest first' (($asked -join ',') -eq '20261229,20261223,20261222' -and $w.Count -eq 1 -and $w[0] -match 'chip of 20261222 could not be read: refused') "$($asked -join ',') $w"
$asked.Clear(); $w.Clear(); $far = @(Join-Year 'chip' $chipKeys @(20261216, 20261217, 20261218, 20261221, 20261222, 20261231) ([ordered]@{}) $near $read 0 $w)
Test-That 'the year of figures: one bad day is stepped over, and the host is left alone once it refuses twice' (($asked -join ',') -eq '20261222,20261221,20261218,20261217' -and ($far[0].d -join ',') -eq '20261221,20261231' -and $w.Count -eq 3) "$($asked -join ',') $($far[0].d -join ',') $w"
Test-That 'the year of figures: today''s file goes before the stored one, and unknown is not zero' ($got['days-chip'] -eq '{"symbol":"days-chip","kind":"days","d":[20261224,20261228,20261229,20261230,20261231]}' -and $got['chip-2330'] -match '"foreign":\[1,2,3,5,6\],"trust":\[1,2,4,0,1\],"dealer":\[1,2,5,2,-3\]' -and $got['chip-5347'] -match '"foreign":\[null,null,0,null,8\]' -and $got['chip-9999'] -eq $null) (@($got.Values) -join ' ')
$got = @{}; foreach ($r in (Join-Year 'margin' $marginKeys @(20261230, 20261231) ([ordered]@{}) ([ordered]@{}) { param($d) @{ '2330' = @(0, 0) } } $null $w)) { $got[$r.symbol] = ConvertTo-RowJson $r }
Test-That 'the year of figures: a stock without margin trading gets no row' ($got['margin-2330'] -match '"long":\[0,0\],"short":\[0,0\]' -and $got.Count -eq 2) (@($got.Values) -join ' ')

$fill = @(1..100 | ForEach-Object { & $cells 10 @{ 0 = '115/06/01'; 1 = '1101'; 4 = '1'; 6 = '1' } }) -join ','
$answers = @{ 'TWT48U_ALL' = '[{"Code":"2330","Date":"1160315","Exdividend":"息","CashDividend":"6.0"},{"Code":"2330","Date":"1151216","Exdividend":"息","CashDividend":"5.0"}]'; 'exright_prepost' = '[]'
  'TWT49U' = '{"stat":"OK","data":[' + (& $cells 10 @{ 0 = '115/12/16'; 1 = '2330'; 4 = '1,425.00'; 5 = '5.0'; 6 = '息' }) + ',' + $fill + ']}'
  'exDailyQ' = '{"tables":[{"data":[' + (& $cells 10 @{ 0 = '115/07/20'; 1 = '5347'; 4 = '88.5'; 6 = '1.5'; 8 = '除權息' }) + ',' + $fill + ']}]}' }
$r = Get-MacroDividends; Test-That 'ex-dividend days: the reference price replaces the announcement, coming days stay' ((ConvertTo-RowJson $r) -eq '{"symbol":"dividend-tw","kind":"dividend","market":"tw","code":["2330","2330","5347"],"day":[20261216,20270315,20260720],"type":["息","息","權息"],"cash":[5,6,1.5],"ref":[1425,null,88.5]}') (ConvertTo-RowJson $r)
$script:divs = @{ AAPL = @(@{ day = '20261110'; cash = 0.26 }, @{ day = '20240101'; cash = 0.24 }) }; $script:exNext = @{ AAPL = '20270208' }
$r = Get-MacroUsDividends; Test-That 'US dividends come from the bars, the next day from the ratings' (($r.day -join ',') -eq '20261110,20270208' -and $r.cash[0] -eq 0.26 -and $null -eq $r.cash[1]) (ConvertTo-RowJson $r)
# Fundamentals of Taiwan: every publication adds to the row of a stock
$sales = { param($c, $m, $v, $before, $year, $ytd) '{"資料年月":"' + $m + '","公司代號":"' + $c + '","營業收入-當月營收":"' + $v + '","營業收入-上月營收":"' + $before + '","營業收入-去年當月營收":"' + $year + '","累計營業收入-前期比較增減(%)":"' + $ytd + '"}' }
$old = [ordered]@{}; $answers = @{ 't187ap05_L' = '[' + (& $sales '2330' '11511' '500' '400' '250' '12.346') + ',' + (& $sales '0000' '11511' '1' '1' '1' '1') + ']'; 't187ap05_O' = '[' + (& $sales '5347' '11510' '30' '20' '0' '-') + ']' }
$got = @{}; foreach ($r in (Get-MacroRevenue)) { $got[$r.code] = $r }
Test-That 'revenue: one line gives three months, and each company goes by its own month' ((ConvertTo-RowJson $got['2330']) -eq '{"symbol":"revenue-2330","kind":"revenue","code":"2330","d":[202511,202610,202611],"v":[250,400,500],"ytd":[null,null,12.35]}' -and ($got['5347'].d -join ',') -eq '202510,202609,202610' -and $null -eq $got['5347'].ytd[2] -and $got.Count -eq 2) (ConvertTo-RowJson $got['2330'])
$old = [ordered]@{ 'revenue-2330' = [pscustomobject]@{ kind = 'revenue'; code = '2330'; d = @(202511, 202610, 202611); v = @(250, 400, 500); ytd = @($null, 9.5, 12.35) }; 'revenue-9999' = [pscustomobject]@{ kind = 'revenue'; code = '9999'; d = @(202611); v = @(7); ytd = @(1) } }
$answers.t187ap05_L = '[' + (& $sales '2330' '11512' '600' '501' '260' '13') + ']'; $got = @{}; foreach ($r in (Get-MacroRevenue)) { $got[$r.code] = $r }
Test-That 'revenue: a new month is added, known months and companies that have not reported stay' ((ConvertTo-RowJson $got['2330']) -match '"d":\[202511,202512,202610,202611,202612\],"v":\[250,260,400,500,600\],"ytd":\[null,null,9.5,12.35,13\]' -and "$($got['9999'].v)" -eq '7') (ConvertTo-RowJson $got['2330'])
$old = [ordered]@{}; $answers = @{ 'BWIBBU_ALL' = '[{"Date":"1151231","Code":"2330","PEratio":"21.88","DividendYield":"1.02","PBratio":"7.97"},{"Date":"1151231","Code":"9999","PEratio":"","DividendYield":"0.00","PBratio":"0.5"}]'; 'peratio_analysis' = '[{"Date":"1151230","SecuritiesCompanyCode":"5347","PriceEarningRatio":"N/A","YieldRatio":"","PriceBookRatio":"1.5"}]' }
$r = Get-MacroValue; Test-That 'a loss has no price-earnings ratio' ((ConvertTo-RowJson $r) -eq '{"symbol":"value-tw","kind":"value","market":"tw","day":20261231,"code":["2330","5347","9999"],"pe":[21.88,null,null],"yield":[1.02,null,0],"pb":[7.97,1.5,0.5]}') (ConvertTo-RowJson $r)
$answers = @{ 't187ap14_L' = '[{"年度":"115","季別":"3","公司代號":"2330","基本每股盈餘(元)":"78.75","營業收入":"200.00","營業利益":"118.10"},{"年度":"115","季別":"3","公司代號":"9999","基本每股盈餘(元)":"-1.20","營業收入":"200.00","營業利益":"--"}]'; 't187ap14_O' = '[{"Year":"115","季別":"2","SecuritiesCompanyCode":"5347","基本每股盈餘":"3.6","營業收入":"0","營業利益":"5"}]' }
$got = @{}; foreach ($r in (Get-MacroEps)) { $got[$r.code] = $r }; Test-That 'earnings per share with the operating margin, a bank has none' ((ConvertTo-RowJson $got['2330']) -match '"d":\[20263\],"v":\[78.75\],"margin":\[59.05\]' -and (ConvertTo-RowJson $got['9999']) -match '"v":\[-1.2\],"margin":\[null\]' -and (ConvertTo-RowJson $got['5347']) -match '"d":\[20262\],"v":\[3.6\],"margin":\[null\]') (@($got.Values | ForEach-Object { ConvertTo-RowJson $_ }) -join ' ')
$shares = { param($c) (@(@(11, 9, 1.5), @(12, 1, 1.1), @(13, 1, 0.9), @(14, 1, 0.8), @(15, 1, 84.1), @(16, 0, 0), @(17, 3370, 100)) | ForEach-Object { "20261231,$c  ,$($_[0]),$($_[1]),5,$($_[2])" }) -join "`r`n" }
$old = [ordered]@{ 'holders-2330' = [pscustomobject]@{ kind = 'holders'; code = '2330'; d = @(20261224); big = @(86); top = @(83.9); n = @(3300) } }; $answers = @{ 'getOD.ashx' = [char]0xFEFF + "資料日期,證券代號,持股分級,人數,股數,占集保庫存數比例%`r`n" + (& $shares '2330') + "`r`n" + (& $shares '5347') + "`r`n" + (& $shares '00878') }
$got = @{}; foreach ($r in (Get-MacroHolders)) { $got[$r.code] = $r }; Test-That 'holders of more than 400 and 1,000 lots, one more week' ((ConvertTo-RowJson $got['2330']) -match '"d":\[20261224,20261231\],"big":\[86,86.9\],"top":\[83.9,84.1\],"n":\[3300,3370\]' -and $got.Count -eq 2) (ConvertTo-RowJson $got['2330'])
$answers.'getOD.ashx' = & $shares '2330'; $why = Get-Why { Get-MacroHolders }; Test-That 'a list of holders that is cut short is refused' ($why -match 'holders of only 1 of 3') $why
$old = [ordered]@{}

$sec = { param($y, $m, $d, $h) [DateTimeOffset]::new($y, $m, $d, $h, 0, 0, [TimeSpan]::Zero).ToUnixTimeSeconds() }
$quotes = '{"quoteResponse":{"result":[{"symbol":"AAPL","earningsTimestamp":' + (& $sec 2026 10 29 21) + ',"earningsTimestampStart":' + (& $sec 2027 1 29 2) + ',"isEarningsDateEstimate":true},{"symbol":"2330.TW","earningsTimestamp":' + (& $sec 2027 1 7 18) + '},{"symbol":"5347.TWO","earningsTimestamp":' + (& $sec 2027 6 1 6) + '}]}}'
$real.session = ${function:Get-YahooSession}
function Get-YahooSession { $c = New-Object psobject; $c | Add-Member ScriptMethod GetStringAsync { @{ Result = $quotes } }; $c | Add-Member ScriptMethod Dispose { }; @{ client = $c; crumb = 'x' } }
$got = @{}; foreach ($r in (Get-MacroEarnings)) { $got[$r.symbol] = $r }
Test-That 'result dates are days of the local market, within 60 days' ("$($got['results-us'].code) $($got['results-us'].day) $($got['results-us'].estimate)" -eq 'AAPL 20270128 1' -and "$($got['results-tw'].code) $($got['results-tw'].day)" -eq '2330 20270108' -and $got.Contains('earnings-2330') -and -not $got.Contains('earnings-AAPL')) (@($got.Values | ForEach-Object { ConvertTo-RowJson $_ }) -join ' ')
${function:Get-YahooSession} = $real.session

# The themes kept by hand in themes.json. With wide.json and uswide.json in -Data, every code has to be a company of today
$own = [IO.File]::ReadAllText($ownFile, [Text.Encoding]::UTF8) | ConvertFrom-Json; $odd = @(); $count = @{}
foreach ($m in 'tw', 'us', 'crypto') {
  foreach ($p in $own.$m.PSObject.Properties) {
    $count[$m]++; $codes = @($p.Value | ForEach-Object { ($_ -split ' ')[0] }); if ($p.Name -match "[$sep|:,]") { $odd += "$($p.Name): a separator in the name" }
    if (@($codes | Select-Object -Unique).Count -ne $codes.Count) { $odd += "$($p.Name): a code twice" }; if ($codes.Count -lt 3 -and $coin.Values -notcontains $p.Name) { $odd += "$($p.Name): only $($codes.Count)" }
    if ($m -eq 'us' -and ($usInd.Values -contains $p.Name -or $usSector.Values -contains $p.Name)) { $odd += "$($p.Name): an industry has this name" }; if ($m -eq 'tw' -and @($p.Value | Where-Object { $_ -notmatch '^[1-9]\d{3} \S' }).Count) { $odd += "$($p.Name): a code without its name" }
  }
}
Test-That 'the themes kept by hand are well formed' (-not $odd.Count -and $count.tw -ge 50 -and $count.us -ge 30 -and $count.crypto -ge 10) "$($count.tw) Taiwanese, $($count.us) American, $($count.crypto) crypto $($odd -join '; ')"
$today = { param($file) $o = @{}; $p = Join-Path $Data "$file.json"; if (Test-Path $p) { $t = ([IO.File]::ReadAllText($p, [Text.Encoding]::UTF8) | ConvertFrom-Json).rows[0]; for ($i = 0; $i -lt $t.code.Count; $i++) { $o[[string]$t.code[$i]] = $t.name[$i] } }; $o }
$ixOwn = Read-Own $ownFile; $names = & $today 'wide'; $listed = @(foreach ($c in $names.get_Keys()) { [pscustomobject]@{ code = $c; name = $names[$c] } }); $x = if ($listed.Count) { @(Test-Own @{ listed = $listed; otc = @(); idle = @() }) -join '; ' } else { '' }
$names = & $today 'uswide'; $gone = if ($names.Count) { @($ixOwn.us.get_Keys() | Where-Object { -not $names.ContainsKey($_) }) } else { @() }; Test-That 'and name companies of today' (-not $x -and -not $gone.Count -and $ixOwn.us['NVDA'].Count -gt 2) "$($listed.Count) and $($names.Count) companies $x $gone"
$ixOwn = @{ tw = @{ '2330' = @('甲', '乙') }; us = @{ 'AAAA' = @('題材'); 'ZZZZ' = @('題材') }; crypto = @{ 'BTC' = @('乙', 'AI'); 'DOT' = @('丙') }; names = @{ '2330' = '台積電'; '1101' = '舊名'; '9998' = '不在了' } }
$x = @(Test-Own @{ listed = @([pscustomobject]@{ code = '2330'; name = '台積電*' }); otc = @([pscustomobject]@{ code = '1101'; name = '新名' }); idle = @() }); Test-That 'a company that left or has another name is reported' ($x.Count -eq 2 -and $x[0] -match ': 9998 不在了$' -and $x[1] -match ': 1101 舊名 -> 新名$') ($x -join ' | ')
$ixTheme = @{ '2330' = @('丙', '甲') }; $ixFine = @{}; $ixGroup = @{}; $ixCoin = @{ 'BTC' = @('artificial-intelligence') }; $x = Get-TwClass '2330' '24'; $y = Get-TwClass '9999' '24'
Test-That 'the themes of both lists, each once' ($x.themes -eq "丙${sep}甲${sep}乙" -and $x.sector -eq '半導體' -and $x.sub -eq '半導體' -and $x.group -eq '' -and $y.themes -eq '') "$($x.themes) | $($y.themes)"
$real.batch = ${function:Get-Batch}; function Get-Batch($Urls) { $o = @{}; foreach ($u in $Urls) { $o[$u] = '[[1798588800000,"1","2","1","1.5","9",0,"5000"]]' }; $o }
$x = New-Object Collections.ArrayList; $seen = [ordered]@{}; foreach ($c in 'BTC', 'DOT', 'NONE') { $seen[$c] = [pscustomobject]@{ name = $c; market_cap = 5 } }; $x = @(Read-Coins $seen 100 $x); ${function:Get-Batch} = $real.batch
Test-That 'a coin takes its first category for its sector, and has one without a category of CoinGecko' ((@($x | ForEach-Object { "$($_.meta.sector):$($_.meta.themes)" }) -join ' ') -eq "AI:AI${sep}乙 丙:丙 其他:") (@($x | ForEach-Object { "$($_.meta.sector):$($_.meta.themes)" }) -join ' ')

# Every stock of Taiwan (wide.ps1). One line of bars.json: read, written, corrected day by day
$file = Join-Path $work 'bars.json'; $line = '{"symbol":"1101","got":20261231,"d":[20261229,20261230],"o":[10,10.5],"h":[11,11],"l":[9.5,10.25],"c":[10.5,11],"v":[300,0],"margin":{"d":[20261230],"long":[5],"short":[0]},"revenue":{"d":[202610,202611],"v":[7,8],"ytd":[null,-1.25]}}'
[IO.File]::WriteAllText($file, "{`"rows`":[`n$line,`n{`"symbol`":`"9999`",`"got`":0}`n]}"); $all = [WideStock]::Load($file); $f = $all['1101']
[WideStock]::Save($file, [WideStock[]]@($all['1101'], $all['9999'])); $t = [IO.File]::ReadAllText($file)
Test-That 'a stock is written the way it was read' ($t -eq "{`"rows`":[`n$line,`n{`"symbol`":`"9999`",`"got`":0}`n]}" -and ($t | ConvertFrom-Json).rows.Count -eq 2 -and -not (Test-Path "$file.part")) "$($t.Length) characters"
$f.Add(20261231, [double[]](11, 12, 11, 11.5, 40), 3); $all['9999'].Add(20261231, [double[]](0, 0, 0, 0, 0), 3); $f.Add(20270104, [double[]](0, 0, 0, 0, 0), 3)
Test-That 'the exchange adds a session, without a trade a flat bar, and the oldest goes' (($f.Days('') -join ',') -eq '20261230,20261231,20270104' -and ($f.List('c') -join ',') -eq '11,11.5,11.5' -and ($f.List('v') -join ',') -eq '0,40,0' -and $all['9999'].Count -eq 0) "$($f.List('c')) $($f.List('v'))"
$f.Correct(20261231, [double[]](11, 12, 11, 11.75, 44)); $f.Correct(20261230, [double[]](21, 22, 20.5, 22, 9)); Test-That 'its numbers win, except over a series rescaled for new shares' (($f.List('c') -join ',') -eq '11,11.75,11.5' -and ($f.List('v') -join ',') -eq '0,44,0') "$($f.List('c')) $($f.List('v'))"
# Yahoo has halved the earlier prices, lost a session and not got the newest one
$f.Take([string[]]('20261229', '20261230', '20270105'), [string[]](5, 5.25, 9), [string[]](5.5, 5.5, 9), [string[]](4.75, 5.125, 9), [string[]](5.25, 5.5, 9), [string[]](600000, 1499, 1000), 1000, [int[]](20261229, 20261230, 20261231, 20270104), 9)
Test-That 'a session Yahoo lacks stays, in the prices of the new series' (($f.Days('') -join ',') -eq '20261229,20261230,20261231,20270104' -and ($f.List('c') -join ',') -eq '5.25,5.5,5.875,5.75' -and ($f.List('v') -join ',') -eq '600,1,88,0') "$($f.Days('')) $($f.List('c')) $($f.List('v'))"
$f.Put('margin', 20261229, [double[]](4, 1), 2, $false); $f.Put('margin', 20261230, [double[]](6, 2), 2, $true); $f.Put('margin', 20261231, [double[]](7, 3), 2, $false); Test-That 'figures go to their day, and the newest are kept' (($f.Days('margin') -join ',') -eq '20261230,20261231' -and ($f.List('margin.long') -join ',') -eq '5,7') "$($f.Days('margin')) $($f.List('margin.long'))"
# One session of both exchanges, found by the names of the columns
$twDay = { param($day, $name) '{"stat":"OK","date":"' + $day + '","tables":[{"fields":["指數","收盤指數"],"data":[["加權","1"]]},{"fields":["證券代號","證券名稱","成交股數","開盤價","最高價","最低價","' + $name + '"],"data":[["2330","台積電","1,234,567","1,000.00","1,010.00","990.00","1,005.00"],["00878","x","1","1","1","1","1"],["1101","台泥","0","--","--","--","--"]]}]}' }
$twoDay = { param($rows) '{"date":"20261231","tables":[{"fields":["代號","名稱","收盤 ","漲跌","開盤 ","最高 ","最低","成交股數  "],"data":[' + $rows + ']}]}' }
$answers = @{ MI_INDEX = & $twDay '20261231' '收盤價'; dailyQuotes = & $twoDay '["5347","世界","88.1","1","87","89","86.5","2,500"],["70001P","權證","1","1","1","1","1","1"]' }; $x = Read-BarDay '20261231'
Test-That 'one session of both exchanges' (($x['2330'] -join ',') -eq '1000,1010,990,1005,1235' -and ($x['5347'] -join ',') -eq '87,89,86.5,88.1,2' -and ($x['1101'] -join ',') -eq '0,0,0,0,0' -and $x.Count -eq 3) "$($x['2330']) | $($x['5347']) | $($x['1101'])"
$answers.dailyQuotes = & $twoDay ''; $a = Read-BarDay '20261231'; $answers.MI_INDEX = & $twDay '20261230' '收盤價'; $b = Read-BarDay '20261231'; Test-That 'a session one exchange does not have yet is not used' ($null -eq $a -and $null -eq $b)
$answers.MI_INDEX = (& $twDay '20261231' '收盤價').Replace('開盤價', '開盤'); $answers.dailyQuotes = & $twoDay '["5347","世界","88.1","1","87","89","86.5","2,500"]'; $why = Get-Why { Read-BarDay '20261231' }; Test-That 'a column with another name stops the reading' ($why -match 'has no column') $why
# The whole run, with the real bars of the pool and eight more stocks Yahoo is asked for: one is new on the market, one gets no answer, one is not traded that day
foreach ($m in 'tw', 'wide', 'bars', 'macro') { foreach ($p in $work, (Join-Path $work 'last-good')) { Remove-Item (Join-Path $p "$m.json") -Force -ErrorAction Ignore } }; Copy-Item (Join-Path $Data 'tw.json') (Join-Path $work 'tw.json'); $script:lastGood = @{}
$real.parts = @{}; foreach ($q in 'Read-TwLists', 'Read-Day', 'Get-Batch', 'Get-TwClass') { $real.parts[$q] = (Get-Item "function:$q").ScriptBlock }
$all = @($tw | Where-Object { $_.meta.board -ne 'index' }); $model = @($all | Where-Object { $_.meta.symbol -eq '2330' })[0].bars; $extra = '1111', '1112', '1113', '1114', '1115', '1116', '1117', '1118'; $calls = New-Object Collections.ArrayList
function Read-TwLists { [pscustomobject]@{ date = $asOf; idle = @([pscustomobject]@{ code = '1118'; name = 'n1118'; board = 'twse'; n = 5 }); ind = @{}; en = @{}; capSum = 1e12; otcSum = 1e12; otc = @(); listed = @(foreach ($c in @($all | ForEach-Object { $_.meta.symbol }) + $extra[0..6]) { [pscustomobject]@{ code = $c; name = $(if ($c -eq '1117') { 'n-DR' } else { "n$c" }); board = 'twse'; cap = 1; n = 1e6 } }) } }
function Get-TwClass($Code, $Number) { @{ sector = '半導體'; sub = '電子'; themes = 'AI、車用'; group = '' } }
$flat = { param($n, $late = 0) $c = $model.d.Count - $n - $late; $secs = @($model.d.GetRange($c, $n) | ForEach-Object { [DateTimeOffset]::ParseExact("$_ +00:00", 'yyyyMMdd zzz', $inv).ToUnixTimeSeconds() + 3600 }); $q = @{}; foreach ($p in @(@('open', 'o'), @('high', 'h'), @('low', 'l'), @('close', 'c'))) { $q[$p[0]] = [double[]]@($model[$p[1]].GetRange($c, $n)) }; $q.volume = [double[]]@($model.v.GetRange($c, $n) | ForEach-Object { 1000 * [double]$_ })
  @{ chart = @{ result = @(@{ meta = @{ gmtoffset = 28800; currency = 'TWD'; longName = 'x'; exchangeTimezoneName = 'Asia/Taipei'; currentTradingPeriod = @{ regular = @{ start = $secs[-1]; end = $secs[-1] + 16200 } } }; timestamp = $secs; indicators = @{ quote = @($q) } }) } } | ConvertTo-Json -Depth 9 -Compress }
$yahoo = @{ long = & $flat 120; short = & $flat 30; late = & $flat 120 1 }
function Get-Batch($Urls) { [void]$calls.AddRange(@($Urls)); $o = @{}; foreach ($u in $Urls) { if ($u -notmatch '/1113\.') { $o[$u] = $(if ($u -match '/1112\.') { $yahoo.short } elseif ($u -match '/1118\.') { $yahoo.late } else { $yahoo.long }) } }; $o }
function Read-Day([string]$Kind, [string]$d) { if ($Kind -eq 'bars') { return @{ '1111' = [double[]](1, 2, 1, 1.5, 77); '1118' = [double[]](0, 0, 0, 0, 0) } }; if ($Kind -eq 'margin') { return @{ '1111' = @(110, 5) } }; @{ '1111' = @(3, 0, -1) } }
$script:facts = @{ dividends = @{ a = @{ code = '1111'; day = 20270105; type = '息'; cash = 1; ref = $null }; b = @{ code = '2330'; day = 20270105; type = '息'; cash = 1; ref = $null } }; revenue = @{ '1111' = @{ '202611' = @{ v = 30.0; ytd = 1.5 }; '202511' = @{ v = 20.0; ytd = $null } }; '0001' = @{ '202611' = @{ v = 1; ytd = 1 } } }; eps = @{}; holders = @{}; value = @{ day = [int]$asOf; map = @{ '1111' = @{ pe = $null; yield = 2.5; pb = 1.1 } } } }
$r = Update-Wide; $j = [IO.File]::ReadAllText($r.file) | ConvertFrom-Json; $s = $j.rows[0]; $i = [Array]::IndexOf($s.code, '1111'); $c = @{}; foreach ($x in $j.rows) { $c[$x.symbol] = $x }
Test-That 'the list has the pool and the others with 71 bars or more' ($r.ok -and $s.code.Count -eq $all.Count + 6 -and $i -ge 0 -and $s.code -notcontains '1112' -and $s.code -notcontains '1113' -and $c.counts.listed -eq $all.Count + 8 -and $c.counts.rated -eq $all.Count + 6 -and $c.counts.waiting -eq 1 -and $c.counts.young -eq 1 -and $calls.Count -eq 8) "$($s.code.Count) of $($all.Count + 8), $($c.counts.waiting) waiting, $($r.warnings -join ' | ')"
Test-That 'the day comes from the exchange, the figures from this run' ($s.date[$i] -eq [int]$asOf -and $s.close[$i] -eq 1.5 -and $s.foreign[$i] -eq [Math]::Min(7, $chipDays) -and $s.trust[$i] -eq 0 -and $s.loan[$i] -eq 0 -and $null -eq $s.pe[$i] -and $s.yield[$i] -eq 2.5 -and $s.yoy[$i] -eq 50 -and $s.ytd[$i] -eq 1.5 -and $s.themes[$i] -eq 'AI、車用' -and $s.spark[$i].Length -eq 60 -and ($c['dividend-tw'].code -join ',') -eq '1111,2330') "$($s.close[$i]) $($s.foreign[$i]) $($s.yoy[$i]) $($c['dividend-tw'].code)"
Test-That 'a depositary receipt has no weight in the index' ($null -eq $s.weight[[Array]::IndexOf($s.code, '1117')] -and $s.weight[$i] -gt 0) "$($s.weight[$i])"
$at = [Array]::IndexOf($s.code, '1118'); $x = [WideStock]::Load($r.bars)['1118']; Test-That 'a stock nobody traded stands at its last price without volume' ($at -ge 0 -and $s.date[$at] -eq [int]$asOf -and $s.chg[$at] -eq 0 -and $x.Count -eq 121 -and $x.List('v')[-1] -eq 0) "$($s.chg[$at]) $($x.Count)"
# The next run: what is there stays, and only what is missing or due is asked for. Yahoo refusing is no reason to fail
$next = { foreach ($m in 'wide', 'bars') { Move-Item (Join-Path $work "$m.json") (Join-Path (Join-Path $work 'last-good') "$m.json") -Force }; $script:lastGood = @{}; $calls.Clear() }
& $next; function Get-Batch($Urls) { [void]$calls.AddRange(@($Urls)); throw 'Yahoo answered only 0 of 9 requests' }; $r = Update-Wide; $b = [IO.File]::ReadAllText($r.file) | ConvertFrom-Json
Test-That 'without Yahoo the list goes on with the exchanges' ($r.ok -and $b.rows[0].code.Count -eq $s.code.Count -and ($b.rows[0].score -join ',') -eq ($s.score -join ',') -and ($r.warnings -join ' ') -match 'answered only 0 of 9') ($r.warnings -join ' | ')
& $next; function Read-TwLists { [pscustomobject]@{ date = $asOf; idle = @(); ind = @{}; en = @{}; capSum = 1e12; otcSum = 1e12; otc = @(); listed = @(foreach ($c in @($all | Select-Object -First 160 | ForEach-Object { $_.meta.symbol })) { [pscustomobject]@{ code = $c; name = "n$c"; board = 'twse'; cap = 1; n = 1e6 } }) } }
$why = Get-Why { Update-Wide }; Test-That 'a list that has lost a tenth of its stocks is refused, and the files of the last run stay' ($why -match 'only 160 stocks have a score' -and -not (Test-Path (Join-Path $work 'wide.json')) -and -not (Test-Path (Join-Path $work 'bars.json')) -and (Test-Path (Join-Path (Join-Path $work 'last-good') 'bars.json'))) $why
foreach ($q in $real.parts.Keys) { Set-Item "function:$q" $real.parts[$q] }; $script:facts = @{}; $script:dayMaps = @{}; $old = [ordered]@{}

# The coins beside the pool, with the real bars of the pool under other names: CoinGecko and Binance are made up
foreach ($m in 'crypto', 'coins', 'coinbars') { foreach ($p in $work, (Join-Path $work 'last-good')) { Remove-Item (Join-Path $p "$m.json") -Force -ErrorAction Ignore } }; Copy-Item (Join-Path $Data 'crypto.json') (Join-Path $work 'crypto.json'); $script:lastGood = @{}; $script:coinLists = $null
$pool = Read-Bars 'crypto'; $clock = $now; $ixCoin = @{ X2 = @('layer-1') }; $btc = $pool['BTC'].row; $eth = $pool['ETH'].row; foreach ($q in 'Get-Json', 'Get-Batch') { $real.parts[$q] = (Get-Item "function:$q").ScriptBlock }
$ms = { param($d) [DateTimeOffset]::ParseExact("$d +00:00", 'yyyyMMdd zzz', $inv).ToUnixTimeMilliseconds() }; $now = [DateTimeOffset]::ParseExact("$($btc.d[-1]) +00:00", 'yyyyMMdd zzz', $inv).AddDays(1.5)
$klines = { param($row, $n, $drop = 0, $k = 1) $c = $row.d.Count; '[' + (@(for ($i = $c - $n; $i -lt $c - $drop; $i++) { '[' + (& $ms $row.d[$i]) + ',"' + ((@(foreach ($x in 'o', 'h', 'l', 'c') { ($k * [double]$row.$x[$i]).ToString('R', $inv) })) -join '","') + '","1",0,"' + (1000 * [double]$row.v[$i]).ToString('R', $inv) + '"]' }) -join ',') + ']' }
$fake = { param($s, $price, $name = "n$s") [pscustomobject]@{ symbol = $s.ToLower(); name = $name; current_price = $price; high_24h = $price * 1.1; low_24h = $price; market_cap = 1e9 } }
$extras = @(1..40 | ForEach-Object { "X$_" }); $hots = @($pool.Keys | Where-Object { $_ -ne 'bench' }); $volumes = @{ THIN = 4e5; SLIM = 2e5; MIXED = 9e6; GOLDY = 9e6; NVDAB = 9e6; YOUNG = 9e6; HALT = 9e6; PEG = 9e6 }; foreach ($s in $hots) { $volumes[$s] = 9e6 }; foreach ($s in $extras) { $volumes[$s] = 6e5 }
function Get-Json([string]$Url, [int]$WaitMs) {
  if ($Url -like '*global*') { return [pscustomobject]@{ data = [pscustomobject]@{ total_market_cap = [pscustomobject]@{ usd = 1e12 } } } }
  if ($Url -like '*ticker*') { return @(foreach ($s in $volumes.Keys) { [pscustomobject]@{ symbol = $s + 'USDT'; quoteVolume = $volumes[$s].ToString($inv); lastPrice = '2' } }) }
  if ($Url -like '*page=1') { return @(foreach ($s in $hots) { & $fake $s 2 }) + @(foreach ($s in $extras[0..19]) { & $fake $s 2 }) }
  @(foreach ($s in $extras[20..39] + 'THIN', 'SLIM', 'YOUNG', 'HALT') { & $fake $s 2 }) + @((& $fake 'MIXED' 3), (& $fake 'GOLDY' 2 'Some Gold'), (& $fake 'NVDAB' 2 'NVIDIA (bStocks Tokenized Stock)'), [pscustomobject]@{ symbol = 'peg'; name = 'Peg'; current_price = 1; high_24h = 1; low_24h = 1; market_cap = 1e9 })
}
$tiny = 1e-9; $answer = & $klines $eth 200; $calls = New-Object Collections.ArrayList
function Get-Batch($Urls) { $o = @{}; foreach ($u in $Urls) { [void]$calls.Add($u); $o[$u] = if ($u -match '=YOUNGUSDT') { & $klines $eth 30 } elseif ($u -match '=HALTUSDT') { & $klines $eth 200 2 } elseif ($u -match '=X1USDT') { & $klines $eth 200 0 $tiny } else { $answer } }; $o }
function Start-Sleep {}
$r = Update-Coins; $j = [IO.File]::ReadAllText($r.file, [Text.Encoding]::UTF8) | ConvertFrom-Json; $s = $j.rows[0]; $c = $j.rows[1]; $i = [Array]::IndexOf($s.code, 'X2'); $low = [Array]::IndexOf($s.code, 'X1'); $n = $eth.d.Count
Test-That 'more coins: neither the pool nor what trades little, is pegged, gold, a stock or another coin of that name' ($r.ok -and ($s.code -join ',') -eq ($extras -join ',') -and $calls.Count -eq 42 -and $c.young -eq 1 -and $c.stopped -eq 1 -and $c.rated -eq 40 -and $c.day -eq $btc.d[-1]) "$($s.code -join ',') $($c | ConvertTo-Json -Compress)"
$want = [SwingScore]::Rate([int[]]$eth.d[($n - 200)..($n - 1)], [double[]]$eth.h[($n - 200)..($n - 1)], [double[]]$eth.l[($n - 200)..($n - 1)], [double[]]$eth.c[($n - 200)..($n - 1)], [double[]]$eth.v[($n - 200)..($n - 1)], $pool['bench'].d, $pool['bench'].c, 199)
Test-That 'their score is the one the pool gets' ($s.score[$i] -eq $want[0] -and $s.setup[$i] -eq $want[1] -and [Math]::Abs($s.ma60[$i] / $want[13] - 1) -lt 1e-8 -and $s.spark[$i].Length -eq 60 -and $s.weight[$i] -eq 0.1 -and $s.sector[$i] -eq '公鏈 L1') "$($s.score[$i]) of $($want[0])"
Test-That 'a price far below a cent keeps its digits' ($s.close[$low] -gt 0 -and [Math]::Abs($s.close[$low] / ($tiny * [double]$eth.c[-1]) - 1) -lt 1e-3 -and [Math]::Abs($s.atr[$low] / ($tiny * $want[14]) - 1) -lt 1e-2) "$($s.close[$low]) $($s.atr[$low])"
$lines = @(([IO.File]::ReadAllText($r.bars, [Text.Encoding]::UTF8) | ConvertFrom-Json).rows); Test-That 'every one of them has its bars' ($lines.Count -eq 40 -and $lines[1].symbol -eq 'crypto-X2' -and $lines[1].d.Count -eq 200 -and $lines[1].c[-1] -eq $eth.c[-1]) "$($lines.Count) $($lines[1].symbol)"
$t = [IO.File]::ReadAllText($r.file, [Text.Encoding]::UTF8).Replace('"X40"', '"THIN"').Replace('"X39"', '"SLIM"'); [IO.File]::WriteAllText((Join-Path $work 'last-good/coins.json'), $t); Remove-Item $r.file; $script:lastGood = @{}; $r = Update-Coins; $s = ([IO.File]::ReadAllText($r.file, [Text.Encoding]::UTF8) | ConvertFrom-Json).rows[0]
Test-That 'one that was listed stays until it falls below half of the limit' ($s.code -contains 'THIN' -and $s.code -notcontains 'SLIM' -and $s.code.Count -eq 41) "$($s.code.Count)"
function Get-Batch($Urls) { $o = @{}; foreach ($u in @($Urls)[0..29]) { $o[$u] = $answer }; $o }; $why = Get-Why { Update-Coins }; Test-That 'too many coins without an answer refuse the file' ($why -match '^no bars of \d+ of \d+ coins') $why
foreach ($q in 'Get-Json', 'Get-Batch') { Set-Item "function:$q" $real.parts[$q] }; $now = $clock; $script:coinLists = $null; $script:lastGood = @{}

# Every larger company of the United States, with the real bars of the pool. Yahoo's list and the bars of the others are made up. First a run that fetches them
foreach ($m in 'us', 'uswide', 'usbars') { foreach ($p in $work, (Join-Path $work 'last-good')) { Remove-Item (Join-Path $p "$m.json") -Force -ErrorAction Ignore } }; $script:lastGood = @{}; $script:divs = @{}; $script:spy = $null
foreach ($q in 'Read-Spy', 'Read-UsLists', 'Get-Batch') { $real.parts[$q] = (Get-Item "function:$q").ScriptBlock }; $again = $usAgain
$text = [IO.File]::ReadAllText((Join-Path $Data 'us.json'), [Text.Encoding]::UTF8); $model = @(($text | ConvertFrom-Json).rows | Where-Object { $_.symbol -eq 'AAPL' })[0]; $n = $model.d.Count; $end = [int]$model.d[-1]; $was = [int]$model.d[-2]
# the same pool a session earlier
$cut = [regex]::Replace($text, '(?m)^\{"symbol".*$', { param($m) if ($m.Value -match ('"d":\[[^\]]*,' + $end + '\]')) { $m.Value -replace '"([dohlcv])":\[([^\]]*),[^,\]]+\]', '"$1":[$2]' } else { $m.Value } })
$utc = { param($d, $h) [DateTimeOffset]::ParseExact("$d +00:00", 'yyyyMMdd zzz', $inv).ToUnixTimeSeconds() + 3600 * $h }; $now = [DateTimeOffset]::FromUnixTimeSeconds((& $utc $was 26))
$chart = { param($count, $k = 1, $paid = 0) $i = $n - $count; $secs = @($model.d[$i..($n - 1)] | ForEach-Object { & $utc $_ 14.5 }); $q = @{}; foreach ($p in @(@('open', 'o'), @('high', 'h'), @('low', 'l'), @('close', 'c'))) { $q[$p[0]] = [double[]]@($model.($p[1])[$i..($n - 1)] | ForEach-Object { $k * $_ }) }; $q.volume = [double[]]$model.v[$i..($n - 1)]
  $r = @{ meta = @{ gmtoffset = -18000; currentTradingPeriod = @{ regular = @{ start = $secs[-1]; end = $secs[-1] + 23400 } }; regularMarketTime = $secs[-1] + 23400 }; timestamp = $secs; indicators = @{ quote = @($q) } }; if ($paid) { $r.events = @{ dividends = @{ x = @{ amount = $paid; date = $secs[-40] } } } }
  @{ chart = @{ result = @($r) } } | ConvertTo-Json -Depth 9 -Compress }
$charts = @{ 'AAAA' = & $chart 300 1 0.4; 'BBBB' = & $chart 300; 'CCCC-A' = & $chart 300; 'MEMB' = & $chart 120; 'YONG' = & $chart 30 }; $calls = New-Object Collections.ArrayList
function Get-Batch($Urls) { $o = @{}; foreach ($u in $Urls) { $s = [regex]::Match($u, 'chart/([^?]+)').Groups[1].Value; [void]$calls.Add($s); if ($charts[$s]) { $o[$u] = $charts[$s] } }; $o }
function Read-Spy { $w = @{ MEMB = 0.01 }; foreach ($r in ($text | ConvertFrom-Json).rows) { if ($null -ne $r.weight) { $w[[string]$r.symbol] = [double]$r.weight } }; @{ weights = $w } }
$lists = @{ quotes = @{}; kinds = @{}; unsure = @{} }; function Read-UsLists($Known) { $script:knew = $Known; $lists }
$put = { param($s, $name, $cap, $traded, $day, $industry = 'Airlines', $hour = 21, $k = 1, $volume = 0)
  $i = if ($day -eq $was) { $n - 2 } else { $n - 1 }; $q = [pscustomobject]@{ symbol = $s; longName = $name; marketCap = $cap; averageDailyVolume3Month = $traded / $model.c[$i]; regularMarketOpen = $k * $model.o[$i]; regularMarketDayHigh = $k * $model.h[$i]; regularMarketDayLow = $k * $model.l[$i]; regularMarketPrice = $k * $model.c[$i]; regularMarketPreviousClose = $k * $model.c[$i - 1]; regularMarketVolume = $(if ($volume) { $volume } else { $model.v[$i] }); regularMarketTime = & $utc $day $hour; gmtOffSetMilliseconds = -18000000; corporateActions = @() }
  $lists.quotes[$s] = $q; $lists.kinds[$s] = @('Industrials', $industry); $q }
$out = @(@('THIN', 'Thin Corporation', 5e9, 4e5, 'Airlines'), @('SMALL', 'Small Corporation', 8e8, 5e7, 'Airlines'), @('FUND', 'Gamma Income Fund', 5e9, 5e7, 'Asset Management'), @('GOLD', 'Some Physical Gold Trust', 5e9, 5e7, 'Asset Management'), @('SHEL', 'Empty Inc.', 5e9, 5e7, 'Shell Companies'), @('PREF-PA', 'Preferred', 5e9, 5e7, 'Airlines'))
$list = { param($day) foreach ($x in $out) { [void](& $put $x[0] $x[1] $x[2] $x[3] $day $x[4]) } }; & $list $was
$a = & $put 'AAAA' 'Alpha Industries, Inc.' 5e9 1e7 $was; $a | Add-Member earningsTimestampStart (& $utc $end 500); $a | Add-Member isEarningsDateEstimate $true; $a.corporateActions = @([pscustomobject]@{ header = 'Dividend'; meta = [pscustomobject]@{ eventType = 'DIVIDEND'; dateEpochMs = 1000 * (& $utc $end (240 + 4)); amount = '0.42' } })
[void](& $put 'BBBB' 'Beta Secured Lending Fund' 2e9 1e7 $was 'Asset Management'); [void](& $put 'CCCC-A' 'Class Corporation' 2e9 1e7 $was); [void](& $put 'MEMB' 'Member plc' 5e8 1e5 $was); [void](& $put 'YONG' 'Young Limited' 2e9 1e7 $was); [void](& $put 'NONE' 'Silent Inc.' 3e9 1e7 $was)
[IO.File]::WriteAllText((Join-Path $work 'us.json'), $cut); $r = Update-UsWide; $j = [IO.File]::ReadAllText($r.file, [Text.Encoding]::UTF8) | ConvertFrom-Json; $s = $j.rows[0]; $c = $j.rows[1]; $pool = Read-Bars 'us'; $pool.Remove('bench'); $old70 = @($pool.Values | Where-Object { $_.d.Count -gt 70 }).Count
$more = @($s.code | Where-Object { -not $pool.Contains($_) }) -join ' '; $at = @{}; for ($i = 0; $i -lt $s.code.Count; $i++) { $at[[string]$s.code[$i]] = $i }
Test-That 'American companies: no funds, shells, preferred shares, nor what is small or hardly traded, unless the index has it' ($r.ok -and $more -eq 'AAAA BBBB CCCC-A MEMB' -and $c.day -eq $was -and $c.listed -eq $pool.Count + 6 -and $c.rated -eq $old70 + 4 -and $c.waiting -eq 1 -and $c.young -eq $pool.Count - $old70 + 1 -and $calls.Count -eq 6) "$more $($c | ConvertTo-Json -Compress)"
$i = $at['AAAA']; $x = [WideStock]::Load($r.bars)['us-AAAA']; $b = $pool['AAPL']; $bench = (Read-Bars 'us')['bench']; $m = $x.Count; $want = [SwingScore]::Rate([int[]]$x.Days(''), [double[]]$x.List('h'), [double[]]$x.List('l'), [double[]]$x.List('c'), [double[]]$x.List('v'), $bench.d, $bench.c, $m - 1)
$mean = 0; foreach ($z in 2..21) { $mean += $model.c[$n - $z] * $model.v[$n - $z] / 2e5 }
Test-That 'their score is the one the pool gets, the turnover is in US$10,000' ($m -eq 299 -and $x.Last -eq $was -and $s.score[$i] -eq $want[0] -and $s.setup[$i] -eq $want[1] -and [Math]::Abs($s.value[$i] / $mean - 1) -lt 1e-4 -and $s.name[$i] -eq 'Alpha Industries' -and $s.sector[$i] -eq '工業' -and $s.sub[$i] -eq '航空' -and $s.spark[$i].Length -eq 60) "$($s.score[$i]) $($want[0]) $($s.value[$i]) $mean $($s.name[$i]) $($s.sub[$i])"
Test-That 'the themes follow the industry' ($s.themes[$i] -eq "$($s.sub[$i])${sep}題材" -and $s.themes[$at['BBBB']] -eq $s.sub[$at['BBBB']] -and $r.warnings -match 'not among the American companies: ZZZZ') "$($s.themes[$i]) | $($s.themes[$at['BBBB']])"
Test-That 'members of the S&P 500 have a weight' ($s.board[$at['MEMB']] -eq 'sp500' -and $s.weight[$at['MEMB']] -eq 0.01 -and $s.board[$i] -eq 'other' -and $null -eq $s.weight[$i] -and $s.weight[$at['AAPL']] -eq $model.weight)
$paid = { param($rows) $d = @($rows | Where-Object { $_.symbol -eq 'dividend-us' })[0]; (0..($d.code.Count - 1) | Where-Object { $d.code[$_] -eq 'AAAA' } | ForEach-Object { "$($d.day[$_]):$($d.cash[$_])" }) -join ' ' }; $next = [DateTimeOffset]::FromUnixTimeSeconds((& $utc $end 240)).ToString('yyyyMMdd', $inv); $report = @($j.rows | Where-Object { $_.symbol -eq 'results-us' })[0]
Test-That 'ex-dividend days come from the bars and the list, result dates from the list' ((& $paid $j.rows) -eq "$($model.d[$n - 40]):0.4 ${next}:0.42" -and ($report.code -join ' ') -eq 'AAAA' -and $report.estimate[0] -eq 1) "$(& $paid $j.rows) $($report.code)"
# The day after: one is carried on from the list, one was split in two, trade in one stopped early, one paid a dividend, one is new on the list, and one answers at last
$turn = { foreach ($m in 'uswide', 'usbars') { Move-Item (Join-Path $work "$m.json") (Join-Path (Join-Path $work 'last-good') "$m.json") -Force }; $script:lastGood = @{}; $script:divs = @{}; $calls.Clear() }
& $turn; $usAgain = 0; $now = [DateTimeOffset]::FromUnixTimeSeconds((& $utc $end 26)); [IO.File]::WriteAllText((Join-Path $work 'us.json'), $text); & $list $end; [void](& $put 'AAAA' 'Alpha Industries, Inc.' 5e9 1e7 $end 'Airlines' 21 1 777777); [void](& $put 'BBBB' 'Beta Secured Lending Fund' 2e9 1e7 $end 'Asset Management' 21 0.5); [void](& $put 'CCCC-A' 'Class Corporation' 2e9 1e7 $end 'Airlines' 17)
$q = & $put 'MEMB' 'Member plc' 5e8 1e5 $end; $q.regularMarketPreviousClose *= 0.99; [void](& $put 'YONG' 'Young Limited' 2e9 1e7 $end); [void](& $put 'NONE' 'Silent Inc.' 3e9 1e7 $end); [void](& $put 'SMALL' 'Small Corporation' 1.2e9 5e7 $end)
$charts['BBBB'] = & $chart 300 0.5; $charts['NONE'] = & $chart 200; $charts['SMALL'] = & $chart 200; $r = Update-UsWide; $j = [IO.File]::ReadAllText($r.file, [Text.Encoding]::UTF8) | ConvertFrom-Json; $all = [WideStock]::Load($r.bars); $a = $all['us-AAAA']; $b = $all['us-BBBB']
Test-That 'the day after is added from the list, and only what does not fit is asked for' ($j.rows[1].day -eq $end -and $a.Count -eq 300 -and $a.Last -eq $end -and $a.Close -eq $model.c[-1] -and $a.List('v')[-1] -eq 777777 -and $all['us-YONG'].Count -eq 30 -and (@($calls | Sort-Object) -join ' ') -eq 'BBBB CCCC-A MEMB NONE SMALL') "$($a.Count) $($a.List('v')[-1]) calls $calls"
Test-That 'after a split the whole series is the new one' ($b.Count -eq 300 -and [Math]::Abs($b.List('c')[0] / $model.c[$n - 300] - 0.5) -lt 1e-3 -and [Math]::Abs($b.Close / $model.c[-1] - 0.5) -lt 1e-3) "$($b.List('c')[0]) of $($model.c[$n - 300])"
Test-That 'a quote that stopped early is not taken for the close, the bars are' ($all['us-CCCC-A'].Last -eq $end -and $all['us-CCCC-A'].List('v')[-1] -eq $model.v[-1] -and $r.warnings -match 'because a session was missing')
Test-That 'earlier dividends stay without the bars being fetched' ((& $paid $j.rows) -eq "$($model.d[$n - 40]):0.4") (& $paid $j.rows)
# While the next session is running there is nothing new. A company stays on the list until it is worth less than the lower limit
$first = [IO.File]::ReadAllLines($r.file, [Text.Encoding]::UTF8)[1]; & $turn; $late = $now.AddHours(16); foreach ($q in $lists.quotes.Values) { $q.regularMarketTime = $late.ToUnixTimeSeconds(); $q.regularMarketPrice *= 1.05 }; $lists.quotes['SMALL'].marketCap = 8e8; $r = Update-UsWide
Test-That 'a running session changes nothing' ([IO.File]::ReadAllLines($r.file, [Text.Encoding]::UTF8)[1] -eq $first -and $calls.Count -eq 0 -and $first -match '"SMALL"') "$calls"
& $turn; $lists.quotes['SMALL'].marketCap = 6e8; $lists.unsure = @{ SMALL = 1 }; $r = Update-UsWide; Test-That 'one that looks too small but got no answer stays' ([IO.File]::ReadAllLines($r.file, [Text.Encoding]::UTF8)[1] -match '"SMALL"')
& $turn; $lists.unsure = @{}; $r = Update-UsWide; Test-That 'and then it leaves, while its bars are kept for a while' ([IO.File]::ReadAllLines($r.file, [Text.Encoding]::UTF8)[1] -notmatch '"SMALL"' -and [WideStock]::Load($r.bars).ContainsKey('us-SMALL') -and $r.warnings -match '1 companies left the list, too small or no longer traded: SMALL') $r.warnings
# Yahoo's list without what some are worth, or how much is traded. NEWC has never been on it
& $turn; $a = $lists.quotes['AAAA']; $b = $lists.quotes['BBBB']; $sizes = @($a.marketCap, $b.averageDailyVolume3Month); $a.PSObject.Properties.Remove('marketCap'); $b.averageDailyVolume3Month = $null; (& $put 'NEWC' 'New Corporation' 5e9 5e7 $end).marketCap = $null; $r = Update-UsWide; $s = ([IO.File]::ReadAllText($r.file, [Text.Encoding]::UTF8) | ConvertFrom-Json).rows[0]
Test-That 'a company without a size is not taken for a small one, a new one waits' ($s.code -contains 'AAAA' -and $s.code -contains 'BBBB' -and $s.code -notcontains 'NEWC' -and $calls -notcontains 'NEWC' -and $r.warnings -notmatch 'left the list') "$($s.code.Count) $calls $($r.warnings)"
Test-That 'who has left the list is still asked for, the pool is not' ($knew -contains 'SMALL' -and $knew -contains 'AAAA' -and $knew -contains 'MEMB' -and $knew -notcontains 'AAPL' -and $knew -notcontains 'ZZZZ') "$($knew.Count)"
& $turn; $lists.quotes['SMALL'].marketCap = $null; $r = Update-UsWide; $s = ([IO.File]::ReadAllText($r.file, [Text.Encoding]::UTF8) | ConvertFrom-Json).rows[0]
Test-That 'one that had left comes back without a size, as long as its bars are there' ($s.code -contains 'SMALL' -and $s.code -notcontains 'NEWC' -and $calls -notcontains 'SMALL') "$($s.code.Count) $calls"
$lists.quotes['SMALL'].marketCap = 6e8; $a | Add-Member marketCap $sizes[0]; $b.averageDailyVolume3Month = $sizes[1]; $lists.quotes.Remove('NEWC'); $lists.kinds.Remove('NEWC')
# What Yahoo leaves out of its list is as it was the time before. ZZZZ has never been on the list
& $turn; $kept = @($lists.quotes['AAAA'], $lists.kinds['AAAA'], $lists.kinds['CCCC-A']); foreach ($q in 'AAAA', 'CCCC-A') { $lists.kinds.Remove($q) }; $lists.quotes.Remove('AAAA'); $lists.unsure = @{ AAAA = 1; ZZZZ = 1 }; $r = Update-UsWide; $s = ([IO.File]::ReadAllText($r.file, [Text.Encoding]::UTF8) | ConvertFrom-Json).rows[0]
$at = @{}; for ($i = 0; $i -lt $s.code.Count; $i++) { $at[[string]$s.code[$i]] = "$($s.name[$i])|$($s.sector[$i])|$($s.sub[$i])|$($s.themes[$i])" }
Test-That 'a company that got no answer keeps its name and sector, and so does one without its sector' ($at['AAAA'] -eq "Alpha Industries|工業|航空|航空${sep}題材" -and $at['CCCC-A'] -eq 'Class|工業|航空|航空' -and -not $at.ContainsKey('ZZZZ')) "$($at['AAAA']) / $($at['CCCC-A'])"
& $turn; $lists.unsure = @{}; $r = Update-UsWide; $s = ([IO.File]::ReadAllText($r.file, [Text.Encoding]::UTF8) | ConvertFrom-Json).rows[0]; Test-That 'one that Yahoo no longer knows leaves the list' ($s.code -notcontains 'AAAA' -and $s.code -contains 'CCCC-A')
$lists.quotes['AAAA'] = $kept[0]; $lists.kinds['AAAA'] = $kept[1]; $lists.kinds['CCCC-A'] = $kept[2]
function Get-Batch($Urls) { throw 'Yahoo answered only 0 of 300 requests' }; & $turn; $usAgain = 100; $r = Update-UsWide; Test-That 'without the bars the list still goes on' ($r.ok -and $r.warnings -match 'answered only 0 of 300')
& $turn; $few = @($text -split "`n")[0..159]; $few[159] = $few[159].TrimEnd(','); [IO.File]::WriteAllText((Join-Path $work 'us.json'), ($few -join "`n") + "`n" + '],"meta":[]}'); $why = Get-Why { Update-UsWide }
Test-That 'a list that has lost a tenth of its companies is refused' ($why -match 'stocks have a score' -and -not (Test-Path (Join-Path $work 'uswide.json')) -and (Test-Path (Join-Path (Join-Path $work 'last-good') 'usbars.json'))) $why
foreach ($q in 'Read-Spy', 'Read-UsLists', 'Get-Batch') { Set-Item "function:$q" $real.parts[$q] }; $now = $clock; $usAgain = $again; $script:lastGood = @{}; $script:divs = @{}

# The pages of Yahoo's list: 600 companies, of which $holes are left out of the first $times readings while others come twice. $shown is how many Yahoo says there are
$real.session = ${function:Get-YahooSession}; $many = @(1..600 | ForEach-Object { "S$_" }); $posts = New-Object Collections.ArrayList; $asked = New-Object Collections.ArrayList
$reply = { param($o) $m = New-Object Net.Http.HttpResponseMessage; $m.Content = New-Object Net.Http.StringContent(($o | ConvertTo-Json -Depth 9 -Compress)); @{ Result = $m } }
$page = { param($url, $body)
  $kind = if ($url -match 'useRecordsResponse') { 'records' } else { 'quotes' }; $from = [int][regex]::Match($body.ReadAsStringAsync().Result, '"offset":(\d+)').Groups[1].Value; if (-not $from) { [void]$posts.Add($kind) }
  $part = @($many | Select-Object -Skip $from -First 250); if (@($posts | Where-Object { $_ -eq $kind }).Count -le $times) { $part = @(foreach ($s in $part) { if ($holes -notcontains $s) { $s } elseif ($shown -eq 600) { $part[0] } }) }
  $rows = @(foreach ($s in $part) { if ($kind -eq 'quotes') { $q = @{ symbol = $s; longName = $s; regularMarketPrice = 10 }; if ($bare -cnotcontains $s) { $q.marketCap = $(if ($tiny -ccontains $s) { 1000 } else { 5e9 }); $q.averageDailyVolume3Month = 1e6 }; $q } else { @{ ticker = $s; sector = 'Energy'; industry = 'Uranium' } } }); & $reply @{ finance = @{ result = @(@{ total = $shown; $kind = $rows }) } } }
$single = { param($url) [void]$asked.Add([regex]::Match([Uri]::UnescapeDataString($url), 'symbols=([^&]*)').Groups[1].Value); if ($mute) { throw 'refused' }; @{ Result = '{"quoteResponse":{"result":[{"symbol":"S7","exchange":"NYQ","longName":"Seven","marketCap":5e9,"regularMarketPrice":10,"averageDailyVolume3Month":1000000},{"symbol":"S8","exchange":"NYQ","longName":"Eight"},{"symbol":"OTCX","exchange":"OQB","longName":"Over the counter"}]}}' } }
function Get-YahooSession { $c = New-Object psobject; $c | Add-Member ScriptMethod PostAsync $page; $c | Add-Member ScriptMethod GetStringAsync $single; $c | Add-Member ScriptMethod Dispose { }; @{ client = $c; crumb = 'x' } }
$read = { param($Holes, $Times, $Shown, $Mute, $Known, $Bare, $Tiny) $posts.Clear(); $asked.Clear(); $w = New-Object Collections.ArrayList; $r = Read-UsLists $Known $w; $script:said = $w -join " "; "$($r.quotes.Count) $($r.kinds.Count) | $($posts -join ' ') | $($asked -join ' ') | $(@($r.unsure.get_Keys()) -join ' ') | $($r.quotes['S7'].longName) | $($w.Count)" }
$got = & $read @() 0 600 $false @('S1', 'S7'); Test-That 'a complete list of companies is read once, and nobody is asked for' ($got -eq '600 600 | quotes records |  |  | S7 | 0') $got
$got = & $read @('S7', 'S300') 1 600 $false @('S1', 'S7', 'OTCX', 'GONE'); Test-That 'a list with holes is read again, and who has left the exchanges stays away' ($got -eq '600 600 | quotes quotes records records | GONE,OTCX |  | S7 | 3') $got
$got = & $read @('S7') 9 599 $false @('S7'); Test-That 'when Yahoo counts too few itself, the missing one is asked for by name' ($got -eq '600 599 | quotes records | S7 |  | Seven | 1') $got
$got = & $read @('S7') 9 600 $true @('S1', 'S7'); Test-That 'after three readings without it and no answer it is unsure, not gone' ($got -eq '599 599 | quotes quotes quotes records records records | S7 | S7 |  | 5') $got
$got = & $read @() 0 600 $false @('S1', 'S7', 'S8') @('S7', 'S8', 'S9'); Test-That 'who has no size on the list is asked for by name, and a new one is not' ($got -eq '600 600 | quotes records | S7,S8 |  | Seven | 1') $got
Test-That 'and the log says what was missing' ($said -match '1 have no market value, 1 no volume, 0 are nowhere') $said
$got = & $read @() 0 600 $false @('S1', 'S7') @() @('S7', 'S9'); Test-That 'so is who would leave for being too small' ($got -eq '600 600 | quotes records | S7 |  | Seven | 1') $got
$got = & $read @() 0 600 $true @('S1', 'S7') @('S7'); Test-That 'and without an answer it is unsure' ($got -eq '600 600 | quotes records | S7 | S7 | S7 | 1') $got
${function:Get-YahooSession} = $real.session

# The record of the candidates, with the real bars of Taiwan. Lists of earlier days: one name still in the pool, one that has left it and cannot be found
foreach ($m in 'tw', 'us', 'crypto') { foreach ($p in $work, (Join-Path $work 'last-good')) { Remove-Item (Join-Path $p "$m.json") -Force -ErrorAction Ignore } }
Copy-Item (Join-Path $Data 'tw.json') (Join-Path $work 'tw.json'); $script:lastGood = @{}
$b = $tw[0].bars.d; $n = $b.Count; $x = @($tw | Where-Object { $_.meta.symbol -eq '2330' })[0].bars; $list = { param($back) $day = $b[$n - 1 - $back]; [pscustomobject]@{ symbol = "picks-tw-$day"; kind = 'picks'; part = 'picks'; got = 20261230; market = 'tw'; day = [int]$day; code = @('2330', '0000'); name = @('a', 'b'); otc = @(0, 0); setup = @('x', 'x'); score = @(80, 70); close = @(1, 1) } }
$old = [ordered]@{ 'track-tw' = [pscustomobject]@{ symbol = 'track-tw'; kind = 'track'; part = 'picks'; got = 20261230; market = 'tw'; d = @(20250102); n = @(3); a5 = @(1.5); b5 = @(1); w5 = @(2); k5 = @(3); a10 = @($null); b10 = @($null); w10 = @($null); k10 = @(0); a20 = @($null); b20 = @($null); w20 = @($null); k20 = @(0) }; 'track-us' = [pscustomobject]@{ symbol = 'track-us'; kind = 'track'; market = 'us'; d = @(20250102) } }
foreach ($back in 4, 6, 8) { $r = & $list $back; $old[$r.symbol] = $r }
$got = @{}; foreach ($r in (Get-MacroPicks)) { $got[$r.symbol] = $r }; $log = $got['track-tw']; $at = { param($back) [Array]::IndexOf([int[]]$log.d, [int]$b[$n - 1 - $back]) }
$want = [Math]::Round(100 * ([double]$x.c[$n - 4] / [double]$x.c[$n - 9] - 1), 2); $new = $got["picks-tw-$($b[$n - 1])"]
Test-That 'today''s candidates are noted with their closing prices' ($new.code.Count -gt 0 -and $new.code.Count -eq $new.close.Count -and @($new.score | Where-Object { $_ -lt 70 }).Count -eq 0 -and $log.n[(& $at 0)] -eq $new.code.Count) "$($new.code.Count) names"
Test-That 'a list is judged after five sessions, a lost price is waited for three days' (-not $got["picks-tw-$($b[$n - 5])"].Contains('r5') -and -not $got["picks-tw-$($b[$n - 7])"].Contains('r5') -and $log.a5[(& $at 8)] -eq $want -and $log.k5[(& $at 8)] -eq 1 -and $log.n[(& $at 8)] -eq 2 -and $null -ne $log.b5[(& $at 8)] -and $null -eq $log.a5[(& $at 6)]) "want $want, got $($log.a5[(& $at 8)]) of $($log.k5[(& $at 8)])"
Test-That 'earlier lines stay, also of a market without bars today' ($log.d[0] -eq 20250102 -and $log.a5[0] -eq 1.5 -and $got.Contains('track-us')) (ConvertTo-RowJson $got['track-us'])
# The record scores the stocks by itself. After a change to the rules in the page: bring SwingScore in stocks.ps1 in line, then put the new value here
$js = ([IO.File]::ReadAllText((Join-Path (Split-Path $PSScriptRoot) 'site/model-engine.js'), [Text.Encoding]::UTF8) -split '(?m)^.*const benchOf')[0] -replace '[ \t\r\n]', ''
$hash = ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($js))) -replace '-', '').ToLower().Substring(0, 12); Test-That 'the rules of the page have not changed since SwingScore was written' ($hash -eq '4151a6e11df1') $hash
$old = [ordered]@{}
# A source that fails keeps its rows for a week; too many failures refuse the file
$names = 'Yahoo', 'Turnover', 'Flows', 'Futures', 'Otc', 'OtcFlows', 'Disposal', 'Chips', 'Margin', 'Dividends', 'UsDividends', 'Revenue', 'Value', 'Eps', 'Holders', 'Picks', 'Coins', 'Cap', 'Fear', 'Funding', 'Sectors', 'Calendar', 'Fomc', 'Earnings', 'News'
foreach ($n in $names) { Set-Item "function:Get-Macro$n" ([scriptblock]::Create("New-Row 'r-$n' 'x' ([ordered]@{ v = 1 })")) }
$file = Join-Path (Join-Path $work 'last-good') 'macro.json'; $write = { param($got) [IO.File]::WriteAllText($file, '{"rows":[{"symbol":"kept","kind":"x","part":"fear","got":' + $got + ',"d":[20261225],"c":[19]}]}'); $script:lastGood = @{}; Remove-Item (Join-Path $work 'macro.json') -Force -ErrorAction Ignore }
${function:Get-MacroFear} = { throw 'down' }
& $write 20261226; $r = Update-Macro; $t = [IO.File]::ReadAllText((Join-Path $work 'macro.json')); Test-That 'a source that fails keeps its last rows' ($r.ok -and $r.rows -eq 25 -and $t -match '"symbol":"kept".*"got":20261226,"d":\[20261225\],"c":\[19\]' -and $r.warnings.Count -eq 1) "$($r.warnings)"
& $write 20261220; $r = Update-Macro; Test-That 'but not for longer than a week' ($r.ok -and $r.rows -eq 24) "$($r.rows) $($r.warnings)"
# The page says why there are no newer futures positions. The note is written anew by every run that fails, and goes with the first that does not
${function:Get-MacroFear} = { New-Row 'r-Fear' 'x' ([ordered]@{ v = 1 }) }; $note = { $r = Update-Macro; "$($r.rows) $([regex]::Matches([IO.File]::ReadAllText((Join-Path $work 'macro.json')), '"futures-note","kind":"note","refused":(true|false)').ForEach({ $_.Groups[1].Value }) -join ',')" }
${function:Get-MacroFutures} = { throw 'https://x/v1/y : Response status code does not indicate success: 403 (Forbidden).' }; & $write 20261226; $got = & $note; Test-That 'a futures source that refuses is noted as such' ($got -eq '25 true') $got
$t = [IO.File]::ReadAllText((Join-Path $work 'macro.json')); & $write 20261226; [IO.File]::WriteAllText($file, $t); ${function:Get-MacroFutures} = { throw 'the open interest of 20261231 does not add up' }; $got = & $note; Test-That 'another failure is not called a refusal, and the earlier note is gone' ($got -eq '25 false') $got
$t = [IO.File]::ReadAllText((Join-Path $work 'macro.json')); & $write 20261226; [IO.File]::WriteAllText($file, $t); ${function:Get-MacroFutures} = { New-Row 'r-Futures' 'x' ([ordered]@{ v = 1 }) }; $got = & $note; Test-That 'no note once the source answers' ($got -eq '25 ') $got
${function:Get-MacroFear} = { throw 'down' }
${function:Get-MacroPicks} = { throw 'down' }; & $write 20260101; $t = [IO.File]::ReadAllText($file).Replace('"part":"fear"', '"part":"picks"'); [IO.File]::WriteAllText($file, $t)
$r = Update-Macro; Test-That 'the record of the candidates is kept however long it fails' ($r.ok -and $r.rows -eq 24 -and [IO.File]::ReadAllText((Join-Path $work 'macro.json')) -match '"symbol":"kept"') "$($r.rows) $($r.warnings)"
foreach ($n in $names[0..4]) { Set-Item "function:Get-Macro$n" { throw 'down' } }
& $write 20261226; $why = Get-Why { Update-Macro }; Test-That 'seven failing sources refuse the file' ($why -match 'only 18 of 25' -and -not (Test-Path (Join-Path $work 'macro.json'))) $why
${function:Get-Text} = $real.text; $now = $real.now; $stamp = $real.stamp

Remove-Item $work -Recurse -Force
"$bad failed"; exit $bad
