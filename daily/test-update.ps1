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
Remove-Item $work -Recurse -Force
"$bad failed"; exit $bad
