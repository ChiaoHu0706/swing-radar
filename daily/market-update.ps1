# Daily market snapshot for the dashboard. Writes tw.json, us.json, crypto.json, ratings.json, macro.json, history.json, wide.json with bars.json, uswide.json with usbars.json, coins.json with coinbars.json, and summary.json to -OutDir.
# Each market stands alone: one that fails or does not pass its checks is reported with ok=false and must not be published. The files of the last good run move to last-good\, where a gap can be filled from.
# Sources: TWSE / TPEx open data, Yahoo Finance chart API, SSGA (SPY, DIA) and Invesco (QQQ, SOXQ) holdings, Binance, CoinGecko. Reads classes.json and keeps index-weights.json beside this script. -Only limits a test run to some markets.
# The files carry no fetch time, so an unchanged market gives the same sha256 and need not be uploaded again.
# Runs on Windows PowerShell 5.1 and on PowerShell 7 (Windows, Linux).
# Only finished daily bars are kept. -LoadOnly defines the functions and stops, for tests.
param([string]$OutDir = (Join-Path (Get-Location).Path 'data'), [int]$Bars = 400, [string[]]$Only = @('tw', 'us', 'crypto', 'coins', 'ratings', 'macro', 'wide', 'uswide', 'history'), [switch]$LoadOnly)

$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; $Only = @($Only | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
foreach ($m in $Only) { if ('tw', 'us', 'crypto', 'coins', 'ratings', 'macro', 'wide', 'uswide', 'history' -notcontains $m) { throw "-Only knows tw, us, crypto, coins, ratings, macro, wide, uswide and history, not '$m'" } }
$watch = [Diagnostics.Stopwatch]::StartNew()
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
[Net.ServicePointManager]::DefaultConnectionLimit = 12
Add-Type -AssemblyName System.IO.Compression, System.Net.Http
$inv = [Globalization.CultureInfo]::InvariantCulture
$now = [DateTimeOffset]::UtcNow
$sep = [string][char]0x3001
$classFile = Join-Path $PSScriptRoot 'classes.json'; $ownFile = Join-Path $PSScriptRoot 'themes.json'

# ---------- Network ----------
# In PowerShell 7 -TimeoutSec ends with the headers; a body that stalls needs a limit of its own
$limit = @{ TimeoutSec = 40 }; if ((Get-Command Invoke-WebRequest).Parameters.ContainsKey('OperationTimeoutSeconds')) { $limit.OperationTimeoutSeconds = 40 }
function Get-Bytes([string]$Url, [int]$WaitMs = 1000) {
  for ($i = 1; $i -le 4; $i++) {
    try { $r = Invoke-WebRequest -Uri $Url -UserAgent 'Mozilla/5.0' -UseBasicParsing @limit; return , $r.RawContentStream.ToArray() }
    catch { if ($i -eq 4) { throw "$Url : $($_.Exception.Message)" }; Start-Sleep -Milliseconds ($WaitMs * $i) }
  }
}
function Get-Text([string]$Url, [int]$WaitMs = 1000) { [Text.Encoding]::UTF8.GetString((Get-Bytes $Url $WaitMs)) }
function Get-Json([string]$Url, [int]$WaitMs = 1000) { Get-Text $Url $WaitMs | ConvertFrom-Json }
# Several downloads at a time; whatever fails is retried one by one, and a url that still fails is left out of the result
function New-Client([string]$Agent = 'Mozilla/5.0') {
  $h = New-Object Net.Http.HttpClientHandler; $h.CookieContainer = New-Object Net.CookieContainer; $h.AutomaticDecompression = 'GZip, Deflate'
  $c = New-Object Net.Http.HttpClient($h); $c.Timeout = [TimeSpan]::FromSeconds(40); [void]$c.DefaultRequestHeaders.TryAddWithoutValidation('User-Agent', $Agent); $c
}
function Get-Batch([string[]]$Urls, [int]$Width = 6, $Client = $null) {
  $http = if ($Client) { $Client } else { New-Client }
  $out = @{}; $Urls = @($Urls | Select-Object -Unique)
  for ($i = 0; $i -lt $Urls.Count; $i += $Width) {
    $part = @($Urls[$i..([Math]::Min($i + $Width, $Urls.Count) - 1)])
    $tasks = @($part | ForEach-Object { $http.GetByteArrayAsync($_) })
    try { [Threading.Tasks.Task]::WaitAll([Threading.Tasks.Task[]]$tasks) } catch {}
    for ($k = 0; $k -lt $part.Count; $k++) { if ($tasks[$k].Status -eq 'RanToCompletion') { $out[$part[$k]] = [Text.Encoding]::UTF8.GetString($tasks[$k].Result) } }
  }
  # A host that refuses most requests is left alone instead of being asked hundreds of times more
  if ($Urls.Count -ge 10 -and $out.Count -lt 0.5 * $Urls.Count) { if (-not $Client) { $http.Dispose() }; throw "$(([Uri]$Urls[0]).Host) answered only $($out.Count) of $($Urls.Count) requests" }
  $row = 0
  foreach ($u in $Urls) {
    if ($out.ContainsKey($u)) { continue }; if ($row -ge 6) { break }
    for ($try = 1; $try -le 3 -and -not $out.ContainsKey($u); $try++) { Start-Sleep -Milliseconds (1200 * $try); try { $out[$u] = [Text.Encoding]::UTF8.GetString($http.GetByteArrayAsync($u).Result) } catch {} }
    if ($out.ContainsKey($u)) { $row = 0 } else { $row++ }
  }
  if (-not $Client) { $http.Dispose() }
  $out
}

# ---------- Numbers and JSON ----------
function ConvertTo-Num($s) { $d = 0.0; if ([double]::TryParse(([string]$s).Replace(',', ''), [Globalization.NumberStyles]::Any, $inv, [ref]$d)) { $d } else { 0.0 } }
function Format-Price([double]$p) {
  if ($p -ge 1) { return [Math]::Round($p, 2, [MidpointRounding]::AwayFromZero).ToString($inv) }
  $p.ToString('G5', $inv) -replace 'E-0?(\d+)$', 'e-$1'
}
# Coins move in small steps at low prices, so they keep about five significant digits
function Format-Coin([double]$p) {
  if ($p -lt 1) { return Format-Price $p }
  [Math]::Round($p, $(if ($p -lt 10) { 4 } elseif ($p -lt 100) { 3 } else { 2 }), [MidpointRounding]::AwayFromZero).ToString($inv)
}
# Company name without its legal form: "The Charles Schwab Corporation" -> "Charles Schwab"
function Get-PlainName([string]$s) {
  $s = ($s -replace '\s*-?\s*(New York Re\w*.*|American Dep\w*.*|Sponsored.*|Common St\w*.*)$', '' -replace '^The\s+', '').Trim()
  do { $was = $s; $s = ($s -replace '[,\s]+(Inc\.?|Corporation|Corp\.?|Company|Incorporated|plc\.?|Ltd\.?|Limited|N\.V\.?|S\.A\.?|Co\.?|Holdings?|Class [A-C]|New|\(The\)?|\(Taiwan\)|&|and)$', '' -replace '[,\s]+$', '').Trim() } while ($s -ne $was)
  $s
}
# Windows PowerShell writes & ' < > as \u0026 and so on, PowerShell 7 does not: the plain sign is written by both, so the files are the same
function ConvertTo-JsonText([string]$s) { (ConvertTo-Json -InputObject $s -Compress).Replace('\u0026', '&').Replace('\u0027', "'").Replace('\u003c', '<').Replace('\u003e', '>') }
# PowerShell 7 turns a time in JSON into a DateTime, Windows PowerShell leaves the text
function ConvertTo-TimeText($v) { if ($v -is [DateTime]) { $v.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ', $inv) } else { [string]$v } }
function New-Bars { $l = @{}; foreach ($k in 'd', 'o', 'h', 'l', 'c', 'v') { $l[$k] = New-Object Collections.Generic.List[string] }; $l }
function Add-Bar($Lists, [string]$Day, $O, $H, $L, $C, $V) {
  $Lists.d.Add($Day); $Lists.o.Add((Format-Price $O)); $Lists.h.Add((Format-Price $H)); $Lists.l.Add((Format-Price $L)); $Lists.c.Add((Format-Price $C)); $Lists.v.Add(([Math]::Round([double]$V)).ToString('0', $inv))
}
function Get-Last($Lists, [string]$Key) { $Lists[$Key][$Lists[$Key].Count - 1] }
function Remove-Bar($Lists, [int]$At) { foreach ($k in 'd', 'o', 'h', 'l', 'c', 'v') { $Lists[$k].RemoveAt($At) } }
function Remove-After($Lists, [string]$Day) { while ($Lists.d.Count -and (Get-Last $Lists 'd') -gt $Day) { Remove-Bar $Lists ($Lists.d.Count - 1) } }
# Overwrites the bar of a day, or puts it in its place. Without a volume the present one stays.
function Set-Bar($Lists, [string]$Day, $O, $H, $L, $C, $V) {
  $new = @{ d = $Day; o = Format-Price $O; h = Format-Price $H; l = Format-Price $L; c = Format-Price $C }; if ($null -ne $V) { $new.v = ([Math]::Round([double]$V)).ToString('0', $inv) }
  $i = $Lists.d.BinarySearch($Day)
  if ($i -ge 0) { foreach ($k in $new.Keys) { $Lists[$k][$i] = $new[$k] } } else { if (-not $new.v) { $new.v = '0' }; $i = -bnot $i; foreach ($k in 'd', 'o', 'h', 'l', 'c', 'v') { $Lists[$k].Insert($i, $new[$k]) } }
}
# Yahoo invents a flat bar without volume for days the exchange was closed. The index has no bar on such a day.
function Remove-PhantomBar($Lists, $IndexDays) {
  for ($i = $Lists.d.Count - 1; $i -ge 0; $i--) { if ($Lists.v[$i] -eq '0' -and $Lists.h[$i] -eq $Lists.l[$i] -and -not $IndexDays.Contains($Lists.d[$i])) { Remove-Bar $Lists $i } }
}
# Days of the last ten sessions that a stock lacks, leaving out those before its first bar
function Get-Gaps($Lists, $Recent) { $n = $Lists.d.Count; $tail = $Lists.d.GetRange([Math]::Max(0, $n - 15), [Math]::Min(15, $n)); @($Recent | Where-Object { $_ -gt $Lists.d[0] -and -not $tail.Contains($_) }) }
# Every session a stock lacks since its first bar
function Get-Holes($Lists, $IndexBars) { $set = Get-Days $Lists; $from = $Lists.d[0]; , @(foreach ($d in $IndexBars.d) { if ($d -gt $from -and -not $set.Contains($d)) { $d } }) }
function Get-Recent($Lists) { $n = $Lists.d.Count; @($Lists.d.GetRange([Math]::Max(0, $n - 10), [Math]::Min(10, $n))) }
function Get-Days($Lists) { $set = New-Object Collections.Generic.HashSet[string]; foreach ($d in $Lists.d) { [void]$set.Add($d) }; , $set }
# Minguo date 1151224 -> 20261224
function ConvertFrom-RocDate([string]$s) { $t = $s.Trim() -replace '\D', ''; if ($t.Length -ne 7) { throw "unexpected date '$s'" }; [string]([int]$t.Substring(0, 3) + 1911) + $t.Substring(3) }

function Get-RowJson($Meta, $Lists) {
  $n = $Lists.d.Count; $skip = [Math]::Max(0, $n - $Bars); $parts = New-Object Collections.Generic.List[string]
  foreach ($k in $Meta.Keys) {
    $v = $Meta[$k]
    $text = if ($null -eq $v) { 'null' } elseif ($v -is [string]) { ConvertTo-JsonText $v } elseif ($v -is [bool]) { $v.ToString().ToLower() } else { ([double]$v).ToString('0.######', $inv) }
    $parts.Add('"' + $k + '":' + $text)
  }
  foreach ($k in 'd', 'o', 'h', 'l', 'c', 'v') { $parts.Add('"' + $k + '":[' + ($Lists[$k].GetRange($skip, $n - $skip) -join ',') + ']') }
  '{' + ($parts -join ',') + '}'
}

# ---------- Yahoo daily bars ----------
function Get-YahooUrl([string]$Symbol) { 'https://query1.finance.yahoo.com/v8/finance/chart/{0}?range=2y&interval=1d&events=div%7Csplit' -f [Uri]::EscapeDataString($Symbol) }
# Parsed chart answer -> finished bars only. Takes the clock as an argument so it can be tested.
function ConvertFrom-Yahoo($Json, [DateTimeOffset]$Clock) {
  $res = $Json.chart.result[0]; $q = $res.indicators.quote[0]; $m = $res.meta; $off = [long]$m.gmtoffset
  $dayOf = { param([long]$t) [DateTimeOffset]::FromUnixTimeSeconds($t + $off).ToString('yyyyMMdd', $inv) }
  # The loop runs about 500 times a stock, so it reads plain arrays and calls no PowerShell function for ordinary prices
  $stamps = @($res.timestamp); $qo = @($q.open); $qh = @($q.high); $ql = @($q.low); $qc = @($q.close); $qv = @($q.volume); $away = [MidpointRounding]::AwayFromZero
  $sessionDay = & $dayOf ([long]$m.currentTradingPeriod.regular.start); $sessionEnd = [long]$m.currentTradingPeriod.regular.end; $clockSec = $Clock.ToUnixTimeSeconds()
  $quoteDay = & $dayOf ([long]$m.regularMarketTime)
  $lists = New-Bars; $lastDay = ''; $n = $stamps.Count; $ld = $lists.d; $lo = $lists.o; $lh = $lists.h; $ll = $lists.l; $lc = $lists.c; $lv = $lists.v
  for ($i = 0; $i -lt $n; $i++) {
    $day = [DateTimeOffset]::FromUnixTimeSeconds([long]$stamps[$i] + $off).ToString('yyyyMMdd', $inv)
    if ($day -eq $lastDay) { continue }
    # the session this bar belongs to is still running
    if ($day -ge $sessionDay -and $clockSec -lt $sessionEnd) { continue }
    $o = $qo[$i]; $h = $qh[$i]; $l = $ql[$i]; $c = $qc[$i]; $v = $qv[$i]
    # Yahoo can leave the newest close empty for hours after the session: the quote in the same answer has it
    if ($null -eq $c -and $i -ge $n - 2 -and $quoteDay -eq $day -and $null -ne $m.regularMarketPrice) {
      $c = [double]$m.regularMarketPrice
      if ($null -eq $h) { $h = $m.regularMarketDayHigh }; if ($null -eq $l) { $l = $m.regularMarketDayLow }; if ($null -eq $v) { $v = $m.regularMarketVolume }
      if ($null -ne $h) { $h = [Math]::Max([double]$h, $c) }; if ($null -ne $l) { $l = [Math]::Min([double]$l, $c) }
    }
    if ($null -eq $c -or $null -eq $o -or $null -eq $h -or $null -eq $l -or [double]$c -le 0) { continue }
    $lastDay = $day
    if ([double]$l -ge 1 -and [double]$o -ge 1 -and [double]$c -ge 1) {
      $ld.Add($day); $lo.Add([Math]::Round([double]$o, 2, $away).ToString($inv)); $lh.Add([Math]::Round([double]$h, 2, $away).ToString($inv)); $ll.Add([Math]::Round([double]$l, 2, $away).ToString($inv)); $lc.Add([Math]::Round([double]$c, 2, $away).ToString($inv)); $lv.Add([Math]::Round([double]$v).ToString('0', $inv))
    } else { Add-Bar $lists $day $o $h $l $c $v }
  }
  if (-not $lists.d.Count) { throw 'no finished bars' }
  $splits = @(); if ($res.events -and $res.events.splits) { $splits = @(foreach ($s in $res.events.splits.PSObject.Properties) { $x = $s.Value; if ([double]$x.denominator -gt 0 -and [double]$x.numerator -gt 0) { @{ day = & $dayOf ([long]$x.date); ratio = [double]$x.numerator / [double]$x.denominator } } }) }
  $divs = @(); if ($res.events -and $res.events.dividends) { $divs = @(foreach ($s in $res.events.dividends.PSObject.Properties) { $x = $s.Value; if ([double]$x.amount -gt 0) { @{ day = & $dayOf ([long]$x.date); cash = [double]$x.amount } } }) }
  [pscustomobject]@{ bars = $lists; name = [string]$m.shortName; long = [string]$m.longName; splits = $splits; divs = $divs; quoteDay = $quoteDay; quoteTime = ([long]$m.regularMarketTime + $off) % 86400 }
}

# ---------- Last good files ----------
$script:lastGood = @{}
function Get-LastGood([string]$Market) {
  if (-not $script:lastGood.ContainsKey($Market)) {
    # a file still in place was not part of this run and is the newest there is
    $map = [ordered]@{}; $p = Join-Path $OutDir "$Market.json"; if (-not (Test-Path $p)) { $p = Join-Path (Join-Path $OutDir 'last-good') "$Market.json" }
    if (Test-Path $p) { foreach ($r in ([IO.File]::ReadAllText($p, [Text.Encoding]::UTF8) | ConvertFrom-Json).rows) { $map[[string]$r.symbol] = $r } }
    $script:lastGood[$Market] = $map
  }
  $script:lastGood[$Market]
}
# Splits of the US names go into a file of their own, so ratings can still be converted on a day the US market is refused
function Save-Splits {
  $t = @(foreach ($e in $script:splits.GetEnumerator()) { (ConvertTo-JsonText $e.Key) + ':[' + (@(foreach ($x in $e.Value) { if ($x) { '["' + $x.day + '",' + ([double]$x.ratio).ToString('R', $inv) + ']' } }) -join ',') + ']' })
  [IO.File]::WriteAllText((Join-Path $OutDir 'splits.json'), '{' + ($t -join ',') + '}', (New-Object Text.UTF8Encoding $false))
}
function Read-Splits {
  $p = Join-Path $OutDir 'splits.json'; if (-not (Test-Path $p)) { return }
  foreach ($e in ([IO.File]::ReadAllText($p, [Text.Encoding]::UTF8) | ConvertFrom-Json).PSObject.Properties) { if (-not $script:splits.ContainsKey($e.Name)) { $script:splits[$e.Name] = @(foreach ($x in $e.Value) { @{ day = [string]$x[0]; ratio = [double]$x[1] } }) } }
}
# Fills the given days from the last good file when both agree on the session before. Returns true when nothing is missing any more.
function Repair-Bars($Lists, $Gaps, $Old) {
  if (-not $Old) { return $false }; $od = @($Old.d | ForEach-Object { [string]$_ }); $all = $true
  foreach ($day in $Gaps) {
    $i = [Array]::IndexOf($od, $day); $at = $Lists.d.BinarySearch($day); $at = -bnot $at
    if ($i -lt 1 -or $at -lt 1 -or $Lists.d[$at - 1] -ne $od[$i - 1] -or [Math]::Abs([double]::Parse($Lists.c[$at - 1], $inv) / [double]$Old.c[$i - 1] - 1) -gt 0.005) { $all = $false; continue }
    Set-Bar $Lists $day $Old.o[$i] $Old.h[$i] $Old.l[$i] $Old.c[$i] $Old.v[$i]
  }
  $all
}

# ---------- Result of one market ----------
# Checks a finished market and writes its file. Throws when it must not be published.
function Save-Market([string]$Market, $Items, $MetaRows, $Rule, $Warnings) {
  $bench = $Items | Where-Object { $_.meta.bench } | Select-Object -First 1
  if (-not $bench) { throw 'benchmark missing' }
  $asOf = Get-Last $bench.bars 'd'; $rows = @($Items | Where-Object { $_.meta.board -ne 'index' }); $recent = Get-Recent $bench.bars
  if ($rows.Count -lt $Rule.minRows) { throw "only $($rows.Count) rows, expected at least $($Rule.minRows)" }
  if ($bench.bars.d.Count -lt 250) { throw "benchmark has only $($bench.bars.d.Count) bars" }
  $long = @($rows | Where-Object { $_.bars.d.Count -ge 120 }).Count
  if ($long -lt $Rule.long * $rows.Count) { throw "only $long of $($rows.Count) rows have 120 bars or more" }
  $have = @{}; foreach ($r in $rows) { $have[[string]$r.meta.symbol] = 1 }; $lost = @($Rule.top | Where-Object { -not $have.ContainsKey($_) })
  if ($lost.Count) { throw "largest names missing: $($lost -join ' ')" }
  $age = ($now.UtcDateTime.Date - [DateTime]::ParseExact($asOf, 'yyyyMMdd', $inv)).Days
  if ($age -gt $Rule.maxAgeDays) { throw "latest bar $asOf is $age days old" }
  $was = (Get-LastGood $Market)[[string]$bench.meta.symbol]; if ($was -and [string]$was.d[-1] -gt $asOf) { throw "latest bar $asOf is older than $($was.d[-1]) in the last good file" }
  $late = @($rows | Where-Object { (Get-Last $_.bars 'd') -ne $asOf -or @(Get-Gaps $_.bars $recent).Count } | ForEach-Object { $_.meta.symbol }); $gone = [Math]::Max(0, $Rule.want - $rows.Count)
  if ($late.Count + $gone -gt 0.1 * $Rule.want) { throw "of $($Rule.want) names, $gone gave no bars and $($late.Count) lack a session up to $asOf" }
  if ($late.Count) { [void]$Warnings.Add("sessions missing up to ${asOf}: " + ($late -join ' ')) }
  $extra = @($rows | ForEach-Object { $_.bars.d.GetRange([Math]::Max(0, $_.bars.d.Count - 8), [Math]::Min(8, $_.bars.d.Count)) } | Where-Object { $_ -gt $recent[0] -and $recent -notcontains $_ } | Group-Object | Where-Object { $_.Count -gt 0.5 * $rows.Count } | ForEach-Object { $_.Name })
  if ($extra.Count) { throw "benchmark lacks $($extra -join ' ')" }
  $sum = ($rows | Where-Object { $_.meta.board -ne 'tpex' -and $null -ne $_.meta.weight } | ForEach-Object { $_.meta.weight } | Measure-Object -Sum).Sum
  if ($sum -lt 50 -or $sum -gt 100.5) { throw "weights add up to $([Math]::Round($sum, 1))%" }
  $m = ($MetaRows | ForEach-Object { '{"label":' + (ConvertTo-JsonText $_[0]) + ',"value":' + (ConvertTo-JsonText $_[1]) + '}' }) -join ','
  $text = '{"rows":[' + "`n" + (@($Items | ForEach-Object { Get-RowJson $_.meta $_.bars }) -join ",`n") + "`n" + '],"meta":[' + $m + ']}'
  [void]($text | ConvertFrom-Json)
  $path = Join-Path $OutDir "$Market.json"; [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $false))
  $script:closes[$Market] = [ordered]@{}; foreach ($r in $rows) { $script:closes[$Market][[string]$r.meta.symbol] = [double]::Parse((Get-Last $r.bars 'c'), $inv) }
  [ordered]@{ ok = $true; asOf = [int]$asOf; rows = $rows.Count; file = $path; bytes = (Get-Item $path).Length; sha256 = (Get-FileHash $path -Algorithm SHA256).Hash.ToLower(); warnings = @($Warnings) }
}

# ---------- Classification ----------
$industry = @{ '01' = '水泥'; '02' = '食品'; '03' = '塑膠'; '04' = '紡織纖維'; '05' = '電機機械'; '06' = '電器電纜'; '08' = '玻璃陶瓷'; '09' = '造紙'; '10' = '鋼鐵'; '11' = '橡膠'; '12' = '汽車'; '14' = '建材營造'; '15' = '航運'; '16' = '觀光餐旅'; '17' = '金融保險'; '18' = '貿易百貨'; '20' = '其他'; '21' = '化學'; '22' = '生技醫療'; '23' = '油電燃氣'; '24' = '半導體'; '25' = '電腦及週邊'; '26' = '光電'; '27' = '通信網路'; '28' = '電子零組件'; '29' = '電子通路'; '30' = '資訊服務'; '31' = '其他電子'; '32' = '文化創意'; '33' = '農業科技'; '35' = '綠能環保'; '36' = '數位雲端'; '37' = '運動休閒'; '38' = '居家生活' }
$usSector = @{ 'Technology' = '資訊科技'; 'Financial Services' = '金融'; 'Healthcare' = '醫療保健'; 'Consumer Cyclical' = '非必需消費'; 'Consumer Defensive' = '必需消費'; 'Communication Services' = '通訊服務'; 'Industrials' = '工業'; 'Energy' = '能源'; 'Utilities' = '公用事業'; 'Real Estate' = '房地產'; 'Basic Materials' = '原物料' }
$coin = @{ 'meme-token' = '迷因幣'; 'centralized-exchange-token-cex' = '交易所平台幣'; 'privacy-coins' = '隱私幣'; 'oracle' = '預言機'; 'layer-2' = '二層網路 L2'; 'layer-1' = '公鏈 L1'; 'decentralized-finance-defi' = 'DeFi'; 'artificial-intelligence' = 'AI'; 'depin' = 'DePIN'; 'real-world-assets-rwa' = 'RWA 實體資產'; 'payment-solutions' = '支付' }
$usInd = @{}
@"
Semiconductors=半導體|Drug Manufacturers—General=大型製藥|Drug Manufacturers—Specialty & Generic=學名藥|Aerospace & Defense=航太國防|Software—Infrastructure=基礎軟體|Computer Hardware=電腦硬體|Banks—Diversified=大型銀行|Software—Application=應用軟體|Credit Services=信用卡與支付|Capital Markets=資本市場|Medical Devices=醫療器材|Semiconductor Equipment & Materials=半導體設備|Telecom Services=電信|Specialty Industrial Machinery=工業機械|Utilities—Regulated Electric=電力|Utilities—Independent Power Producers=獨立發電|Oil & Gas Refining & Marketing=煉油|Oil & Gas Integrated=綜合油氣|Oil & Gas E&P=油氣探勘|Oil & Gas Midstream=油氣運輸|Biotechnology=生技|Internet Content & Information=網路平台|Communication Equipment=通訊設備|Financial Data & Stock Exchanges=交易所與金融數據|Banks—Regional=區域銀行|Restaurants=餐飲|Insurance—Property & Casualty=產險|Insurance—Diversified=綜合保險|Insurance Brokers=保險經紀|Beverages—Non-Alcoholic=飲料|Home Improvement Retail=居家修繕零售|Discount Stores=量販|Auto Manufacturers=汽車|Information Technology Services=資訊服務|Diagnostics & Research=檢測與研究|Entertainment=娛樂|Farm & Heavy Construction Machinery=重型機械|Consumer Electronics=消費電子|Travel Services=旅遊|REIT—Industrial=工業不動產|REIT—Specialty=特殊不動產|REIT—Healthcare Facilities=醫療不動產|Medical Distribution=醫藥通路|Healthcare Plans=健康保險|Engineering & Construction=工程營建|Gold=黃金|Copper=銅|Conglomerates=綜合企業|Internet Retail=電商|Household & Personal Products=家用品|Railroads=鐵路|Asset Management=資產管理|Electronic Components=電子零組件|Specialty Chemicals=特用化學|Advertising Agencies=廣告科技|Tobacco=菸草|Apparel Retail=服飾零售|Medical Instruments & Supplies=醫療儀器與耗材|Electrical Equipment & Parts=電力設備|Footwear & Accessories=鞋類|Mortgage Finance=房貸|Auto Parts=汽車零件|Specialty Business Services=商務服務|Industrial Distribution=工業通路|Electronic Gaming & Multimedia=電玩|Lodging=飯店|Oil & Gas Equipment & Services=油田服務|Confectioners=零食|Scientific & Technical Instruments=科學儀器|Airlines=航空|Packaged Foods=包裝食品|Farm Products=農產品|Food Distribution=食品通路|Grocery Stores=超市|Department Stores=百貨公司|Specialty Retail=專業零售|Luxury Goods=精品|Apparel Manufacturing=服飾製造|Residential Construction=住宅營建|Resorts & Casinos=度假村與賭場|Gambling=博弈|Leisure=休閒|Personal Services=個人服務|Auto & Truck Dealerships=汽車經銷|Recreational Vehicles=休旅車|Furnishings, Fixtures & Appliances=家具家電|Packaging & Containers=包裝|Education & Training Services=教育|Beverages—Brewers=啤酒|Beverages—Wineries & Distilleries=酒類|Medical Care Facilities=醫療機構|Health Information Services=醫療資訊|Pharmaceutical Retailers=藥局|Insurance—Life=壽險|Insurance—Specialty=特殊保險|Insurance—Reinsurance=再保險|Real Estate Services=不動產服務|REIT—Retail=零售不動產|REIT—Residential=住宅不動產|REIT—Office=辦公不動產|REIT—Diversified=綜合不動產|REIT—Mortgage=抵押不動產|REIT—Hotel & Motel=飯店不動產|Utilities—Regulated Gas=天然氣|Utilities—Regulated Water=自來水|Utilities—Diversified=綜合公用事業|Utilities—Renewable=再生能源|Oil & Gas Drilling=油氣鑽探|Solar=太陽能|Uranium=鈾|Steel=鋼鐵|Aluminum=鋁|Silver=白銀|Chemicals=化學|Agricultural Inputs=肥料與農藥|Building Materials=建材|Building Products & Equipment=建材設備|Other Industrial Metals & Mining=工業金屬礦業|Other Precious Metals & Mining=貴金屬礦業|Integrated Freight & Logistics=物流|Trucking=貨運|Marine Shipping=海運|Waste Management=廢棄物處理|Rental & Leasing Services=租賃|Staffing & Employment Services=人力服務|Consulting Services=顧問服務|Security & Protection Services=保全服務|Tools & Accessories=工具|Metal Fabrication=金屬加工|Pollution & Treatment Controls=污染防治|Broadcasting=廣播電視|Publishing=出版|Electronics & Computer Distribution=電子通路|Financial Conglomerates=金融集團|Airports & Air Services=機場與航空服務|Thermal Coal=動力煤|Coking Coal=煉焦煤|Lumber & Wood Production=木材|Paper & Paper Products=造紙|Textile Manufacturing=紡織|Real Estate—Development=不動產開發|Real Estate—Diversified=不動產綜合經營|Business Equipment & Supplies=辦公設備|Shell Companies=
"@.Trim() -split '\|' | ForEach-Object { $k, $v = $_ -split '=', 2; $usInd[$k] = $v }
function Get-Index($Obj) { $ix = @{}; foreach ($p in $Obj.PSObject.Properties) { foreach ($c in $p.Value) { if (-not $ix.ContainsKey($c)) { $ix[$c] = @() }; if ($ix[$c] -notcontains $p.Name) { $ix[$c] += $p.Name } } }; $ix }
# The themes kept by hand in themes.json, one index a market. Behind a Taiwanese code stands the name of the company, "names" keeps it for Test-Own
$ixOwn = @{ tw = @{}; us = @{}; crypto = @{}; names = @{} }; $ownFault = ''
function Read-Own([string]$Path) {
  $own = [IO.File]::ReadAllText($Path, [Text.Encoding]::UTF8) | ConvertFrom-Json; $out = @{ names = @{} }
  foreach ($m in 'tw', 'us', 'crypto') {
    $ix = @{}; foreach ($p in $own.$m.PSObject.Properties) { foreach ($x in $p.Value) { $code, $name = [string]$x -split ' ', 2; if (-not $ix.ContainsKey($code)) { $ix[$code] = @() }; $ix[$code] += $p.Name; if ($m -eq 'tw') { $out.names[$code] = [string]$name } } }
    $out[$m] = $ix
  }
  $out
}
# What themes.json says about Taiwan that is no longer so: companies that left the exchanges and companies with another name
function Test-Own($Lists) {
  $now = @{}; foreach ($s in @($Lists.listed) + @($Lists.otc) + @($Lists.idle)) { $now[$s.code] = $s.name }; $gone = @(); $other = @()
  foreach ($c in @($ixOwn.names.get_Keys() | Sort-Object)) { $was = $ixOwn.names[$c]; if (-not $now.ContainsKey($c)) { $gone += "$c $was" } elseif ($now[$c].TrimEnd('*') -ne $was.TrimEnd('*')) { $other += "$c $was -> $($now[$c])" } }
  if ($gone.Count) { 'in themes.json but no longer listed: ' + ($gone -join ', ') }; if ($other.Count) { 'other name than in themes.json: ' + ($other -join ', ') }
}
# Names from several lists as one text, each name once
function Join-Tags { @($args | ForEach-Object { $_ } | Where-Object { $_ } | Select-Object -Unique) -join $sep }

$stamp = $now.ToString('yyyy-MM-ddTHH:mm:ssZ', $inv)

# ---------- Taiwan ----------
# Every ordinary share of both exchanges with the prices of its latest day, asked for once a run: Update-Tw picks the pool from it, Update-Wide (wide.ps1) takes all of it.
# "idle" are the ones without a price that day. "n" is the number of shares.
function Read-TwLists {
  if ($script:twLists) { return $script:twLists }
  $csv = (Get-Text 'https://www.twse.com.tw/exchangeReport/STOCK_DAY_ALL?response=open_data').Trim() -split '\r?\n' | Select-Object -Skip 1 | ConvertFrom-Csv -Header date, code, name, shares, value, open, high, low, close, chg, deals
  $twse = ConvertFrom-RocDate $csv[0].date; $shares = @{}; $ind = @{}; $en = @{}
  foreach ($r in (Get-Json 'https://openapi.twse.com.tw/v1/opendata/t187ap03_L')) { $p = @($r.PSObject.Properties); $code = $p[1].Value.Trim(); $shares[$code] = ConvertTo-Num $p[$p.Count - 1].Value; $ind[$code] = [string]$p[5].Value; $en[$code] = ([string]$p[27].Value).Trim() }
  foreach ($r in (Get-Json 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O')) { $code = $r.SecuritiesCompanyCode.Trim(); $ind[$code] = [string]$r.SecuritiesIndustryCode; $en[$code] = ([string]$r.Symbol).Trim() }
  $idle = New-Object Collections.ArrayList
  $listed = @(foreach ($r in $csv) {
    $code = $r.code.Trim(); $px = ConvertTo-Num $r.close; if (-not $shares.ContainsKey($code)) { continue }
    if ($px -gt 0) { [pscustomobject]@{ code = $code; name = $r.name.Trim(); board = 'twse'; date = $twse; o = ConvertTo-Num $r.open; h = ConvertTo-Num $r.high; l = ConvertTo-Num $r.low; c = $px; v = ConvertTo-Num $r.shares; value = ConvertTo-Num $r.value; cap = $shares[$code] * $px; n = $shares[$code] } }
    else { [void]$idle.Add([pscustomobject]@{ code = $code; name = $r.name.Trim(); board = 'twse'; n = $shares[$code] }) }
  })
  $otc = @(foreach ($r in (Get-Json 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes')) {
    $code = $r.SecuritiesCompanyCode.Trim(); $px = ConvertTo-Num $r.Close; if ($code -notmatch '^[1-9]\d{3}$') { continue }; $n = ConvertTo-Num $r.Capitals
    if ($px -gt 0) { [pscustomobject]@{ code = $code; name = $r.CompanyName.Trim(); board = 'tpex'; date = ConvertFrom-RocDate $r.Date; o = ConvertTo-Num $r.Open; h = ConvertTo-Num $r.High; l = ConvertTo-Num $r.Low; c = $px; v = ConvertTo-Num $r.TradingShares; value = ConvertTo-Num $r.TransactionAmount; cap = $n * $px; n = $n } }
    else { [void]$idle.Add([pscustomobject]@{ code = $code; name = $r.CompanyName.Trim(); board = 'tpex'; n = $n }) }
  })
  if ($listed.Count -lt 800 -or $otc.Count -lt 600) { throw "exchange lists look short: $($listed.Count) listed, $($otc.Count) OTC" }
  $script:twLists = [pscustomobject]@{ date = $twse; listed = $listed; otc = $otc; idle = @($idle); ind = $ind; en = $en; capSum = ($listed | Measure-Object cap -Sum).Sum; otcSum = ($otc | Measure-Object cap -Sum).Sum }
  $script:twLists
}
# Industry, finer sector, themes and groups of one company
function Get-TwClass([string]$Code, [string]$Number) {
  $base = if ($industry.ContainsKey($Number)) { $industry[$Number] } else { '其他' }
  @{ sector = $(if ($ixFine.ContainsKey($Code)) { $ixFine[$Code][0] } else { $base }); sub = $base; themes = (Join-Tags $ixTheme[$Code] $ixOwn.tw[$Code]); group = ($ixGroup[$Code] -join $sep) }
}
function Update-Tw {
  $warn = New-Object Collections.ArrayList; $items = New-Object Collections.ArrayList
  $t = Read-TwLists; $twse = $t.date; $listed = $t.listed; $otc = $t.otc; $ind = $t.ind; $en = $t.en; $capSum = $t.capSum; $otcSum = $t.otcSum
  if ($ownFault) { [void]$warn.Add($ownFault) }; foreach ($x in @(Test-Own $t)) { [void]$warn.Add($x) }
  $pick = @{}
  $listed | Sort-Object value -Descending | Select-Object -First 100 | ForEach-Object { $pick[$_.code] = $_ }
  $listed | Sort-Object cap -Descending | Select-Object -First 50 | ForEach-Object { $pick[$_.code] = $_ }
  $otc | Sort-Object value -Descending | Select-Object -First 25 | ForEach-Object { $pick[$_.code] = $_ }
  $listed + $otc | Where-Object { $ixGroup.ContainsKey($_.code) -and $_.value -ge 1e8 } | ForEach-Object { $pick[$_.code] = $_ }
  foreach ($s in $otc) { $script:otcCodes[$s.code] = 1 }
  $list = @($pick.Values | Sort-Object cap -Descending); $url = @{}; foreach ($s in $list) { $url[$s.code] = Get-YahooUrl ($s.code + $(if ($s.board -eq 'twse') { '.TW' } else { '.TWO' })) }
  $top = @($listed | Sort-Object cap -Descending | Select-Object -First 10 | ForEach-Object { $_.code })
  $ixy = ConvertFrom-Yahoo (Get-Json (Get-YahooUrl '^TWII')) $now; $ix = $ixy.bars; $day0 = Get-Last $ix 'd'
  # The exchange's own index history decides which days were sessions and what the index did on them
  $day = [DateTime]::ParseExact($twse, 'yyyyMMdd', $inv); $months = @($twse); if ($day.Day -le 15) { $months = @($day.AddDays(-$day.Day).ToString('yyyyMMdd', $inv)) + $months }
  foreach ($mo in $months) {
    try { $h = @((Get-Json "https://www.twse.com.tw/rwd/zh/TAIEX/MI_5MINS_HIST?date=$mo&response=json" 3000).data | Where-Object { $_ }) } catch { $h = @(); [void]$warn.Add("TWSE index history $mo unavailable") }
    foreach ($x in $h) { $d = ConvertFrom-RocDate ($x[0] -replace '^(\d{2})/', '0$1/'); if ($d -ge $ix.d[0] -and (ConvertTo-Num $x[4]) -gt 0) { Set-Bar $ix $d (ConvertTo-Num $x[1]) (ConvertTo-Num $x[2]) (ConvertTo-Num $x[3]) (ConvertTo-Num $x[4]) $null } }
  }
  if ((Get-Last $ix 'd') -lt $twse) { throw "index has no bar for $twse" }; if ($day0 -lt $twse) { [void]$warn.Add("index bar $twse taken from TWSE") }
  # A day the stock list does not have yet counts only when it is over and quoted to its end
  $cut = ''; $tpe = $now.ToOffset([TimeSpan]::FromHours(8))
  if ((Get-Last $ix 'd') -gt $twse -and $tpe.ToString('yyyyMMdd', $inv) -eq (Get-Last $ix 'd') -and ($tpe.TimeOfDay.TotalMinutes -lt 885 -or $ixy.quoteTime -lt 48600)) { $cut = $ix.d[$ix.d.Count - 2]; Remove-After $ix $cut }
  if ((Get-Last $ix 'd') -gt $twse) { [void]$warn.Add("the exchange list stops at $twse, $(Get-Last $ix 'd') comes from Yahoo alone") }
  $got = Get-Batch @($list | ForEach-Object { $url[$_.code] })
  [void]$items.Add(@{ meta = [ordered]@{ symbol = '^TWII'; name = '加權指數'; board = 'index'; bench = $true; weight = $null }; bars = $ix })
  $fail = @(); $fixed = @(); $kept = @(); $filled = @(); $jump = @(); $days = Get-Days $ix
  foreach ($s in $list) {
    try {
      $y = ConvertFrom-Yahoo ($got[$url[$s.code]] | ConvertFrom-Json) $now; $b = $y.bars; if ($cut) { Remove-After $b $cut }; Remove-PhantomBar $b $days; $last = Get-Last $b 'd'
      $abbr = [string]$en[$s.code]; $full = Get-PlainName $y.long; if (-not $full -or $full -match '[^\x20-\x7e]') { $full = $abbr }
      # The exchange's own numbers win for its latest day
      if ($s.o -gt 0 -and $last -le $s.date -and $s.date -le (Get-Last $ix 'd')) {
        $yo = 0.0; $yc = 0.0; $yv = 0.0; if ($last -eq $s.date) { $yo = [double]::Parse((Get-Last $b 'o'), $inv); $yc = [double]::Parse((Get-Last $b 'c'), $inv); $yv = [double]::Parse((Get-Last $b 'v'), $inv) }
        # open and close off by the same factor: Yahoo has already rescaled its history for a split, the exchange's number would be a false jump
        if ($yo -gt 0 -and [Math]::Abs($s.o / $yo - 1) -gt 0.02 -and [Math]::Abs(($s.o / $yo) / ($s.c / $yc) - 1) -lt 0.005) { $kept += $s.code }
        else { Set-Bar $b $s.date $s.o $s.h $s.l $s.c $s.v; if ([Math]::Abs($yc - $s.c) -gt 0.011 -or [Math]::Abs($yv - $s.v) -gt 0.2 * $s.v) { $fixed += $s.code } }
      }
      for ($i = 0; $i -lt $b.v.Count; $i++) { $b.v[$i] = [Math]::Round([double]::Parse($b.v[$i], $inv) / 1000).ToString('0', $inv) }
      $holes = Get-Holes $b $ix; if ($holes.Count) { $had = $b.d.Count; [void](Repair-Bars $b $holes (Get-LastGood 'tw')[$s.code]); if ($b.d.Count -gt $had) { $filled += $s.code } }
      if ($b.c.Count -gt 1) { $mv = [double]::Parse((Get-Last $b 'c'), $inv) / [double]::Parse($b.c[$b.c.Count - 2], $inv) - 1; if ([Math]::Abs($mv) -gt 0.11) { $jump += '{0} {1:0.0}%' -f $s.code, (100 * $mv) } }
      $k = Get-TwClass $s.code $ind[$s.code]; $sum = if ($s.board -eq 'twse') { $capSum } else { $otcSum }
      [void]$items.Add(@{ meta = [ordered]@{ symbol = $s.code; name = $s.name; en = $full; abbr = $abbr; board = $s.board; bench = $false; weight = 100 * $s.cap / $sum; sector = $k.sector; sub = $k.sub; themes = $k.themes; group = $k.group }; bars = $b })
    } catch { $fail += $s.code }
  }
  if ($fail.Count) { [void]$warn.Add('no bars: ' + ($fail -join ' ')) }; if ($fixed.Count) { [void]$warn.Add("latest bar corrected from the exchange: $($fixed.Count)") }
  if ($kept.Count) { [void]$warn.Add('history already rescaled, exchange bar not used: ' + ($kept -join ' ')) }; if ($filled.Count) { [void]$warn.Add("missing session filled from the last good file: $($filled.Count)") }; if ($jump.Count) { [void]$warn.Add('moved more than the 10% limit: ' + ($jump -join ', ')) }
  Save-Market 'tw' $items @(@('權值占比日期', $twse), @('權值占比算法', '發行股數 × 收盤價 ÷ 全體上市普通股合計；上櫃股則除以全體上櫃普通股合計'), @('股票池', '上市成交值前 100、上市市值前 50、上櫃成交值前 25，加上當日成交值 1 億元以上的集團股'), @('分類來源', '產業別：證交所、櫃買中心；電子細產業、集團與一部分題材：Yahoo 奇摩股市；其他題材由本站整理'), @('日線', 'Yahoo Finance，已還原分割、未還原股利，成交量單位為張；最新一日以證交所、櫃買中心收盤價核對')) @{ minRows = 150; maxAgeDays = 13; want = $list.Count; top = $top; long = 0.9 } $warn
}

# ---------- United States ----------
# Fund holdings stand in for index weights: SPY = S&P 500, DIA = Dow, QQQ = Nasdaq-100, SOXQ = PHLX Semiconductor
function Read-Ssga([string]$Fund) {
  $zip = New-Object IO.Compression.ZipArchive((New-Object IO.MemoryStream(, (Get-Bytes "https://www.ssga.com/us/en/intermediary/library-content/products/fund-data/etfs/us/holdings-daily-us-en-$Fund.xlsx" 3000))))
  $read = { param($n) $e = $zip.GetEntry($n); if ($e) { $r = New-Object IO.StreamReader($e.Open()); $t = $r.ReadToEnd(); $r.Close(); [xml]$t } }
  $ss = & $read 'xl/sharedStrings.xml'; $strings = @(); if ($ss) { $strings = @($ss.sst.si | ForEach-Object { $_.InnerText }) }
  $grid = @(foreach ($r in (& $read 'xl/worksheets/sheet1.xml').worksheet.sheetData.row) { $h = @{}; foreach ($c in $r.c) { $h[($c.r -replace '\d', '')] = if ($c.t -eq 's') { $strings[[int]$c.v] } elseif ($c.t -eq 'inlineStr') { $c.InnerText } else { [string]$c.v } }; $h })
  $head = $grid | Where-Object { $_.Values -contains 'Ticker' } | Select-Object -First 1
  $cT = ($head.GetEnumerator() | Where-Object { $_.Value -eq 'Ticker' }).Key; $cW = ($head.GetEnumerator() | Where-Object { $_.Value -eq 'Weight' }).Key
  $w = @{}; foreach ($g in $grid) { if ($g[$cT] -match '^[A-Z][A-Z.]*$' -and (ConvertTo-Num $g[$cW]) -gt 0) { $w[$g[$cT].Replace('.', '-')] = ConvertTo-Num $g[$cW] } }
  @{ weights = $w; asOf = [string]($grid | Select-Object -First 5 | ForEach-Object { $_.Values } | Where-Object { $_ -match 'As of' } | Select-Object -First 1) }
}
function Read-Invesco([string]$Id, [string]$IdType) {
  $j = Get-Json "https://dng-api.invesco.com/cache/v1/accounts/en_US/shareclasses/$Id/holdings/fund?idType=$IdType&interval=monthly&productType=ETF" 3000
  $w = @{}; foreach ($x in $j.holdings) { $s = ([string]$x.ticker).Trim(); if ($s -match '^[A-Z][A-Z./]*$' -and $x.securityTypeName -match 'Common|Deposit[ao]ry|ADR|REIT|Share' -and [double]$x.percentageOfTotalNetAssets -gt 0) { $w[($s -replace '[./]', '-')] = [double]$x.percentageOfTotalNetAssets } }
  @{ weights = $w; asOf = [string]$j.effectiveBusinessDate }
}
# Members and weights of the three smaller indexes. A list that fails or looks wrong is replaced by the last good one, however old: the warning and the page name its date.
$weightFile = Join-Path $PSScriptRoot 'index-weights.json'
function Get-IndexWeights($Warn) {
  $old = $null; if (Test-Path $weightFile) { try { $old = [IO.File]::ReadAllText($weightFile, [Text.Encoding]::UTF8) | ConvertFrom-Json; foreach ($p in $old.PSObject.Properties) { if ($p.Value.got) { $p.Value.got = ConvertTo-TimeText $p.Value.got } } } catch {} }
  $out = [ordered]@{}; $save = [ordered]@{}
  foreach ($q in @(@('dow', { Read-Ssga 'dia' }, 28, 32), @('ndx', { Read-Invesco 'QQQ' 'ticker' }, 90, 115), @('sox', { Read-Invesco '46138G615' 'cusip' }, 25, 36))) {
    $k = $q[0]
    try {
      $r = & $q[1]; $sum = ($r.weights.Values | Measure-Object -Sum).Sum
      if ($r.weights.Count -lt $q[2] -or $r.weights.Count -gt $q[3] -or $sum -lt 96 -or $sum -gt 101) { throw "$($r.weights.Count) names, $([Math]::Round($sum, 1))%" }
      $out[$k] = @{ weights = $r.weights; asOf = $r.asOf; got = $stamp }; $save[$k] = $out[$k]
    } catch {
      $why = $_.Exception.Message; $o = if ($old -and $old.$k.got) { $old.$k } else { $null }; if ($o) { $save[$k] = $o }
      if ($o) { $w = @{}; foreach ($x in $o.weights.PSObject.Properties) { $w[$x.Name] = [double]$x.Value }; $out[$k] = @{ weights = $w; asOf = $o.asOf; got = $o.got }; [void]$Warn.Add("$k members reused from $($o.got): $why") }
      else { $out[$k] = @{ weights = @{}; asOf = '' }; [void]$Warn.Add("$k members unavailable: $why") }
    }
  }
  try { [IO.File]::WriteAllText("$weightFile.tmp", ($save | ConvertTo-Json -Depth 4 -Compress), (New-Object Text.UTF8Encoding $false)); Move-Item "$weightFile.tmp" $weightFile -Force } catch { [void]$Warn.Add('index-weights.json not updated') }
  $out
}
function Update-Us {
  $warn = New-Object Collections.ArrayList; $items = New-Object Collections.ArrayList
  $spy = Read-Spy; $wt = $spy.weights; $asOf = $spy.asOf; $odd = @()
  if ($wt.Count -lt 480) { throw "SPY holdings list has only $($wt.Count) names" }
  $us = New-Object Collections.Generic.List[string]; $wt.GetEnumerator() | Sort-Object @{ Expression = 'Value'; Descending = $true }, Key | Select-Object -First 110 | ForEach-Object { $us.Add($_.Key) }
  try {
    (Get-Json 'https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?scrIds=most_actives&count=100').finance.result[0].quotes | Where-Object { $_.marketCap -ge 2e10 -and $_.quoteType -eq 'EQUITY' } |
      Sort-Object { $_.regularMarketVolume * $_.regularMarketPrice } -Descending | Select-Object -First 30 | ForEach-Object { if (-not $us.Contains($_.symbol)) { $us.Add($_.symbol) } }
  } catch { [void]$warn.Add('most active list unavailable') }
  # Every member of the Dow, the Nasdaq-100 and the PHLX Semiconductor index
  # get_Keys(), because on a table that holds the ticker KEYS .Keys would be that entry. Sorted, because PowerShell 7 lists a table in a new order every time and the file would never be the same twice.
  $ixw = Get-IndexWeights $warn; foreach ($k in $ixw.Keys) { foreach ($s in @($ixw[$k].weights.get_Keys() | Sort-Object)) { if (-not $us.Contains($s)) { $us.Add($s) } } }
  # Names not classified yet are looked up once and remembered
  $new = @($us | Where-Object { -not $cls.us.$_ -or -not $cls.us.$_[0] })
  if ($new.Count) {
    $look = @{}; foreach ($s in $new) { $look[$s] = "https://query1.finance.yahoo.com/v1/finance/search?q=$([Uri]::EscapeDataString($s))&quotesCount=10&newsCount=0" }
    $ans = @{}; try { $ans = Get-Batch @($look.Values) } catch { [void]$warn.Add("sector lookup: $($_.Exception.Message)") }; $changed = $false
    foreach ($s in $new) { try { $q = ($ans[$look[$s]] | ConvertFrom-Json).quotes | Where-Object { $_.symbol -eq $s } | Select-Object -First 1; if ($q.sector) { $cls.us | Add-Member -NotePropertyName $s -NotePropertyValue @([string]$q.sector, [string]$q.industry) -Force; $changed = $true } } catch {} }
    if ($changed) { try { $tmp = "$classFile.tmp"; [IO.File]::WriteAllText($tmp, ($cls | ConvertTo-Json -Depth 5 -Compress), (New-Object Text.UTF8Encoding $false)); Move-Item $tmp $classFile -Force } catch { [void]$warn.Add('classes.json not updated') } }
  }
  $ix = ConvertFrom-Yahoo (Get-Json (Get-YahooUrl '^GSPC')) $now
  if ($ix.quoteDay -eq (Get-Last $ix.bars 'd') -and $ix.quoteTime -lt 46500) { throw "the S&P 500 quote of $($ix.quoteDay) stops before the close" }
  $got = Get-Batch (@('^DJI', '^IXIC', '^SOX' | ForEach-Object { Get-YahooUrl $_ }) + @($us | ForEach-Object { Get-YahooUrl $_ })); $blank = @(); $stuck = @(); $quoted = @{}
  [void]$items.Add(@{ meta = [ordered]@{ symbol = '^GSPC'; name = 'S&P 500'; board = 'index'; bench = $true; weight = $null }; bars = $ix.bars }); $fail = @()
  foreach ($q in @(@('^DJI', '道瓊工業'), @('^IXIC', '那斯達克'), @('^SOX', '費城半導體'))) {
    $b = (ConvertFrom-Yahoo ($got[(Get-YahooUrl $q[0])] | ConvertFrom-Json) $now).bars
    if ((Get-Last $b 'd') -ne (Get-Last $ix.bars 'd')) { [void]$warn.Add("$($q[0]) stops at $(Get-Last $b 'd')") }
    [void]$items.Add(@{ meta = [ordered]@{ symbol = $q[0]; name = $q[1]; board = 'index'; bench = $false; weight = $null }; bars = $b })
  }
  $days = Get-Days $ix.bars
  foreach ($s in $us) {
    try {
      $b = ConvertFrom-Yahoo ($got[(Get-YahooUrl $s)] | ConvertFrom-Json) $now; Remove-PhantomBar $b.bars $days; $script:splits[$s] = $b.splits; $script:divs[$s] = $b.divs; $holes = Get-Holes $b.bars $ix.bars; if ($holes.Count) { [void](Repair-Bars $b.bars $holes (Get-LastGood 'us')[$s]) }
      if ($b.quoteDay -eq (Get-Last $ix.bars 'd') -and $b.quoteDay -eq (Get-Last $b.bars 'd')) { $quoted[$s] = $b }
      $w = $null; if ($wt.ContainsKey($s)) { $w = $wt[$s] }
      # The short name is cut at about 30 letters, so the long one comes first
      $nm = Get-PlainName $(if ($b.long) { $b.long } else { $b.name })
      $u = $cls.us.$s; $sec = ''; $sub = ''; if ($u) { if ($usSector.ContainsKey([string]$u[0])) { $sec = $usSector[[string]$u[0]] }; $sub = [string]$u[1]; if ($usInd.ContainsKey($sub)) { $sub = $usInd[$sub] } elseif ($sub) { $odd += $sub } }; if (-not $sec) { $blank += $s }
      [void]$items.Add(@{ meta = [ordered]@{ symbol = $s; name = $nm; board = $(if ($null -ne $w) { 'sp500' } else { 'other' }); bench = $false; weight = $w; dow = $ixw.dow.weights[$s]; ndx = $ixw.ndx.weights[$s]; sox = $ixw.sox.weights[$s]; sector = $sec; sub = $sub; themes = (Join-Tags $sub $ixOwn.us[$s]); group = '' }; bars = $b.bars })
    } catch { $fail += $s }
  }
  if ($fail.Count) { [void]$warn.Add('no bars: ' + ($fail -join ' ')) }; if ($odd.Count) { [void]$warn.Add('industries without a Chinese name: ' + (($odd | Select-Object -Unique) -join '; ')) }
  # A quote that stopped well before most others is not a close: that bar is left out. Works on half days too; the indexes keep quoting after the close and are no measure.
  if ($quoted.Count) { $times = @($quoted.Values | ForEach-Object { $_.quoteTime } | Sort-Object); $mid = $times[[Math]::Floor($times.Count / 2)]; foreach ($s in @($quoted.get_Keys())) { if ($quoted[$s].quoteTime -lt $mid - 1800) { Remove-Bar $quoted[$s].bars ($quoted[$s].bars.d.Count - 1); $stuck += $s } } }
  if ($stuck.Count) { [void]$warn.Add('quote stopped before the close: ' + ($stuck -join ' ')) }; if ($blank.Count) { [void]$warn.Add('no sector: ' + ($blank -join ' ')) }; if ($blank.Count -gt 0.1 * $us.Count) { throw "$($blank.Count) of $($us.Count) names have no sector" }
  $r = Save-Market 'us' $items @(@('權值占比', "以 ETF 持股代表指數權重：S&P 500 用 SPY（$asOf）、道瓊工業用 DIA（$($ixw.dow.asOf)）、那斯達克 100 用 QQQ（$($ixw.ndx.asOf)）、費城半導體用 SOXQ（$($ixw.sox.asOf)）"), @('股票池', 'S&P 500 權重前 110 檔，道瓊工業、那斯達克 100、費城半導體的全部成分股，加上市值 200 億美元以上、成交最熱的美國掛牌股最多 30 檔'), @('分類來源', 'Yahoo Finance 產業分類；題材由本站整理'), @('日線', 'Yahoo Finance，已還原分割、未還原股利；未收盤的當日日線不列入')) @{ minRows = 100; maxAgeDays = 6; want = $us.Count; top = @($us | Select-Object -First 10); long = 0.9 } $warn
  Save-Splits; $r
}

# ---------- Crypto ----------
# What CoinGecko and Binance list right now, read once for both lists of coins
function Read-CoinLists {
  if ($script:coinLists) { return $script:coinLists }
  $total = [double](Get-Json 'https://api.coingecko.com/api/v3/global' 20000).data.total_market_cap.usd; Start-Sleep -Seconds 2
  $cg = Get-Json 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1' 20000
  $vol = @{}; $px = @{}; foreach ($t in (Get-Json 'https://data-api.binance.vision/api/v3/ticker/24hr')) { if ($t.symbol.EndsWith('USDT')) { $vol[$t.symbol] = [double]::Parse($t.quoteVolume, $inv); $px[$t.symbol] = [double]::Parse($t.lastPrice, $inv) } }
  $script:coinLists = @{ total = $total; coins = @(foreach ($c in $cg) { $c }); vol = $vol; px = $px }; $script:coinLists
}
# The first -Most coins that trade for at least -Least dollars in 24 hours. Those in -Listed stay until they fall below half of it, so a coin near the limit does not come and go every day
function Select-Coins($Coins, $Lists, [int]$Most, [double]$Least, $Skip = @{}, $Listed = @{}) {
  $seen = [ordered]@{}; $vol = $Lists.vol; $px = $Lists.px
  foreach ($c in $Coins) {
    if ($seen.Count -ge $Most) { break }
    $sym = $c.symbol.ToUpper(); $pair = $sym + 'USDT'; $need = if ($Listed.ContainsKey($sym)) { $Least / 2 } else { $Least }
    $pegged = [Math]::Abs([double]$c.current_price - 1) -lt 0.03 -and ([double]$c.high_24h - [double]$c.low_24h) -lt 0.02
    if ($pegged -or $seen.Contains($sym) -or $Skip.Contains($sym) -or -not $vol.ContainsKey($pair) -or $vol[$pair] -lt $need -or $c.name -match 'Wrapped|Staked|Gold|USD|Euro|Tokenized') { continue }
    # same ticker, different coin: skip when the two prices disagree
    if (-not ([double]$c.current_price -gt 0) -or [Math]::Abs($px[$pair] / [double]$c.current_price - 1) -gt 0.05) { continue }
    $seen[$sym] = $c
  }
  $seen
}
# The pool of crypto.json
function Select-HotCoins($Lists) { Select-Coins @($Lists.coins | Select-Object -First 150) $Lists 40 3e6 }
# Daily bars and description of the given coins. Returns the items, and the coins without an answer in -Fail
function Read-Coins($Seen, [double]$Total, $Fail) {
  $link = @{}; foreach ($s in $Seen.Keys) { $link[$s] = "https://data-api.binance.vision/api/v3/klines?symbol=$([Uri]::EscapeDataString($s + 'USDT'))&interval=1d&limit=$($Bars + 1)" }
  $got = Get-Batch @($link.Values); $today = [DateTimeOffset]::new($now.UtcDateTime.Date, [TimeSpan]::Zero).ToUnixTimeMilliseconds()
  foreach ($s in $Seen.Keys) {
    try {
      $lists = New-Bars
      foreach ($x in ($got[$link[$s]] | ConvertFrom-Json)) { if ([long]$x[0] -lt $today) { $lists.d.Add([DateTimeOffset]::FromUnixTimeMilliseconds([long]$x[0]).ToString('yyyyMMdd', $inv)); $lists.o.Add((Format-Coin $x[1])); $lists.h.Add((Format-Coin $x[2])); $lists.l.Add((Format-Coin $x[3])); $lists.c.Add((Format-Coin $x[4])); $lists.v.Add([Math]::Round([double]::Parse($x[7], $inv) / 1000).ToString('0', $inv)) } }
      if (-not $lists.d.Count) { throw 'no finished bars' }
      $tags = @(@($ixCoin[$s] | Where-Object { $_ } | ForEach-Object { $coin[$_] }) + @($ixOwn.crypto[$s]) | Where-Object { $_ } | Select-Object -Unique)
      @{ meta = [ordered]@{ symbol = $s; name = [string]$Seen[$s].name; board = 'crypto'; bench = ($s -eq 'BTC'); weight = 100 * [double]$Seen[$s].market_cap / $Total; sector = $(if ($tags) { $tags[0] } else { '其他' }); sub = ''; themes = ($tags -join $sep); group = '' }; bars = $lists }
    } catch { [void]$Fail.Add($s) }
  }
}
function Update-Crypto {
  $warn = New-Object Collections.ArrayList; $fail = New-Object Collections.ArrayList
  $lists = Read-CoinLists; $seen = Select-HotCoins $lists; $items = @(Read-Coins $seen $lists.total $fail)
  if ($fail.Count) { [void]$warn.Add('no bars: ' + ($fail -join ' ')) }
  Save-Market 'crypto' $items @(@('權值占比', '個別市值 ÷ 加密貨幣總市值，抓取當下的 CoinGecko 數字'), @('幣種池', '市值前 150 名中，在 Binance 有 USDT 交易對且 24 小時成交 300 萬美元以上的幣種，依市值取最多 40 種，排除穩定幣、包裝代幣、黃金代幣與股票代幣'), @('分類來源', 'CoinGecko 類別，較細的類別由本站整理'), @('日線', 'Binance 現貨，以 UTC 換日，成交量單位為千 USDT；未收盤的當日日線不列入')) @{ minRows = 20; maxAgeDays = 2; want = $seen.Count; top = @($seen.Keys | Select-Object -First 3); long = 0.7 } $warn
}

# ---------- Analyst ratings ----------
# US-listed depositary receipts of Taiwan companies: the only place where named banks' ratings of them are public
$adrOf = @{ '2330' = 'TSM'; '2303' = 'UMC'; '3711' = 'ASX'; '2412' = 'CHT'; '8150' = 'IMOS' }
function ConvertTo-JsonNum($v, [string]$Format = '0.####') { if ($null -eq $v) { 'null' } else { ([double]$v).ToString($Format, $inv) } }
# One quoteSummary answer -> consensus fields plus the newest call of each firm within a year.
# Yahoo keeps each call's target as it was issued, while prices are adjusted for splits: a target older than a split is divided by its ratio.
# The previous target is judged by the firm's own older call: on the old scale only if that call came before the split and has the same number (Yahoo sometimes gives it already converted).
# Without that evidence only a clear split ratio is tested; the small ratios of spin-offs are left alone.
# When the splits are not known, a target far from the price is left out instead.
function ConvertFrom-Ratings($Json, [double]$Close, [DateTimeOffset]$Clock, $Splits = @(), [bool]$Known = $true) {
  $x = $Json.quoteSummary.result[0]; $f = $x.financialData; $t = @($x.recommendationTrend.trend | Where-Object { $_.period -eq '0m' })[0]
  $o = [ordered]@{ key = [string]$f.recommendationKey; mean = $f.recommendationMean.raw; n = $f.numberOfAnalystOpinions.raw; target = $f.targetMeanPrice.raw; low = $f.targetLowPrice.raw; high = $f.targetHighPrice.raw }
  # A target far from the price is a unit or split mismatch, not an opinion
  if ($null -eq $o.target -or ($Close -gt 0 -and ($o.target / $Close -gt 6 -or $o.target / $Close -lt 0.15))) { $o.target = $null; $o.low = $null; $o.high = $null }
  if ($o.key -eq 'none') { $o.key = '' }
  foreach ($k in 'strongBuy', 'buy', 'hold', 'sell', 'strongSell') { $o[$k] = if ($t) { $t.$k } else { $null } }
  $since = $Clock.AddDays(-365).ToUnixTimeSeconds(); $seen = @{}; $calls = New-Object Collections.Generic.List[string]
  $dayAt = { param([long]$e) [DateTimeOffset]::FromUnixTimeSeconds($e).ToString('yyyyMMdd', $inv) }
  $hist = @($x.upgradeDowngradeHistory.history | Where-Object { $_ -and $_.firm -and $_.toGrade } | Sort-Object { [long]$_.epochGradeDate } -Descending); $first = @{}; $older = @{}
  foreach ($h in $hist) { if (-not $first.ContainsKey($h.firm)) { $first[$h.firm] = 1 } elseif (-not $older.ContainsKey($h.firm)) { $older[$h.firm] = $h } }
  foreach ($h in $hist) {
    if ([long]$h.epochGradeDate -lt $since) { break }
    if ($seen.ContainsKey($h.firm)) { continue }; $seen[$h.firm] = 1
    $cur = if ([double]$h.currentPriceTarget -gt 0) { [double]$h.currentPriceTarget } else { $null }; $was = if ([double]$h.priorPriceTarget -gt 0) { [double]$h.priorPriceTarget } else { $null }
    $day = & $dayAt ([long]$h.epochGradeDate); $b = $older[$h.firm]; $k = 1.0
    $from = if ($b) { & $dayAt ([long]$b.epochGradeDate) } else { '' }; $set = if ($b) { [double]$b.currentPriceTarget } else { 0 }
    foreach ($sp in $Splits) {
      if ($sp.day -gt $day) { if ($cur) { $cur /= $sp.ratio }; if ($was) { $was /= $sp.ratio } }
      elseif ($from -lt $sp.day) { $k *= $sp.ratio }
    }
    # a split fell between the firm's older call and this one: the previous target may be on the old scale
    if ($cur -and $was -and $k -ne 1) {
      $raw = [double]$h.priorPriceTarget; $same = $set -gt 0 -and [Math]::Abs($raw / $set - 1) -lt 0.01; $done = $set -gt 0 -and [Math]::Abs($raw * $k / $set - 1) -lt 0.01
      if ($same -or (-not $done -and [Math]::Abs([Math]::Log($k)) -gt 0.4 -and [Math]::Abs([Math]::Log($was / $cur / $k)) -lt 0.5 * [Math]::Abs([Math]::Log($was / $cur)))) { $was /= $k }
    }
    if (-not $Known -and $Close -gt 0) { if ($cur -and ($cur / $Close -gt 4 -or $cur / $Close -lt 0.25)) { $cur = $null }; if ($was -and ($was / $Close -gt 4 -or $was / $Close -lt 0.25)) { $was = $null } }
    $calls.Add('[' + ($day, (ConvertTo-JsonText $h.firm), (ConvertTo-JsonText $h.toGrade), (ConvertTo-JsonText $h.fromGrade), (ConvertTo-JsonText $h.action), (ConvertTo-JsonNum $cur), (ConvertTo-JsonNum $was) -join ',') + ']')
  }
  [pscustomobject]@{ fields = $o; calls = $calls }
}
function Get-YahooSession {
  $client = New-Client
  try { [void]$client.GetAsync('https://fc.yahoo.com/').Result } catch {}
  $crumb = $client.GetStringAsync('https://query1.finance.yahoo.com/v1/test/getcrumb').Result
  if (-not $crumb -or $crumb.Length -gt 40 -or $crumb -match '[<{ ]') { throw 'Yahoo gave no session key' }
  @{ client = $client; crumb = $crumb }
}
function Update-Ratings {
  $warn = New-Object Collections.ArrayList
  # A market that failed today keeps its last good list, so the other one's ratings still get refreshed
  foreach ($m in 'tw', 'us') {
    if ($script:closes.Contains($m)) { continue }
    $old = Get-LastGood $m; if (-not $old.Count) { throw "no $m list, neither today's nor an earlier one" }
    $script:closes[$m] = [ordered]@{}; foreach ($r in $old.Values) { if ($r.board -ne 'index') { $script:closes[$m][[string]$r.symbol] = [double]$r.c[-1]; if ($r.board -eq 'tpex') { $script:otcCodes[[string]$r.symbol] = 1 } } }
    [void]$warn.Add("$m names and prices from the last good file")
  }
  $y = Get-YahooSession; $client = $y.client; $crumb = $y.crumb
  $link = { param($s, $mods) 'https://query1.finance.yahoo.com/v10/finance/quoteSummary/{0}?modules={1}&crumb={2}' -f [Uri]::EscapeDataString($s), $mods, [Uri]::EscapeDataString($crumb) }
  $all = 'upgradeDowngradeHistory,recommendationTrend,financialData,calendarEvents'; $jobs = New-Object Collections.ArrayList
  Read-Splits
  foreach ($s in $script:closes.tw.get_Keys()) { $sfx = if ($script:otcCodes.ContainsKey($s)) { '.TWO' } else { '.TW' }; [void]$jobs.Add(@{ m = 'tw'; s = $s; c = $script:closes.tw[$s]; url = & $link ($s + $sfx) $all; adr = $(if ($adrOf.ContainsKey($s)) { & $link $adrOf[$s] $all }) }) }
  foreach ($s in $script:closes.us.get_Keys()) { [void]$jobs.Add(@{ m = 'us'; s = $s; c = $script:closes.us[$s]; url = & $link $s $all; adr = $null }) }
  $got = Get-Batch @($jobs | ForEach-Object { $_.url; if ($_.adr) { $_.adr } }) 4 $client; $client.Dispose()
  $rows = New-Object Collections.Generic.List[string]; $fail = @(); $rated = @{ tw = 0; us = 0 }; $named = 0
  # A name that gives no answer today keeps its last good row (one line of the file), unless it was split in the last days
  $before = @{}; $carried = @(); $fresh = $now.AddDays(-14).ToString('yyyyMMdd', $inv); $p = Join-Path (Join-Path $OutDir 'last-good') 'ratings.json'
  if (Test-Path $p) { foreach ($line in [IO.File]::ReadAllLines($p, [Text.Encoding]::UTF8)) { if ($line -match '^\{"market":"(\w+)","symbol":"([^"]+)"') { $before[$Matches[1] + ' ' + $Matches[2]] = $line.TrimEnd(',') } } }
  foreach ($j in $jobs) {
    try {
      if (-not $got.ContainsKey($j.url)) { throw 'no answer' }
      $q = $got[$j.url] | ConvertFrom-Json; $x = $q.quoteSummary.result[0].calendarEvents.exDividendDate.raw; if ($j.m -eq 'us' -and $x) { $script:exNext[$j.s] = [DateTimeOffset]::FromUnixTimeSeconds([long]$x).ToString('yyyyMMdd', $inv) }
      $r = ConvertFrom-Ratings $q $j.c $now @($(if ($j.m -eq 'us') { $script:splits[$j.s] })) ($j.m -eq 'us' -and $script:splits.ContainsKey($j.s)); $calls = $r.calls; $adr = ''
      if ($j.adr -and -not $got.ContainsKey($j.adr)) { [void]$warn.Add("no answer for the US listing $($adrOf[$j.s])"); if ($before[$j.m + ' ' + $j.s] -match '"adr":"\w') { throw 'no answer for the US listing' } }
      if ($j.adr -and $got.ContainsKey($j.adr)) { $calls = (ConvertFrom-Ratings ($got[$j.adr] | ConvertFrom-Json) 0 $now @($script:splits[$adrOf[$j.s]])).calls; if ($calls.Count) { $adr = $adrOf[$j.s] } }
      if (-not $r.fields.key -and $null -eq $r.fields.target -and -not $calls.Count) { continue }
      $rated[$j.m]++; $named += $calls.Count
      $p = New-Object Collections.Generic.List[string]; $p.Add('"market":"' + $j.m + '"'); $p.Add('"symbol":' + (ConvertTo-JsonText $j.s)); $p.Add('"adr":"' + $adr + '"')
      foreach ($k in $r.fields.Keys) { $v = $r.fields[$k]; $p.Add('"' + $k + '":' + $(if ($k -eq 'key') { ConvertTo-JsonText $v } else { ConvertTo-JsonNum $v })) }
      $rows.Add('{' + ($p -join ',') + ',"calls":[' + ($calls -join ',') + ']}')
    } catch {
      $fail += $j.s; $old = $before[$j.m + ' ' + $j.s]
      if ($old -and -not @($script:splits[$j.s] | Where-Object { $_ -and $_.day -ge $fresh }).Count) { $rows.Add($old); $carried += $j.s }
    }
  }
  if ($fail.Count -gt 0.2 * $jobs.Count) { throw "$($fail.Count) of $($jobs.Count) names gave no answer" }
  if ($rated.us -lt 80 -or $rated.tw -lt 40) { throw "ratings for only $($rated.us) US and $($rated.tw) Taiwan names" }
  if ($fail.Count) { [void]$warn.Add("no answer: $($fail -join ' '). Kept from the last good file: $($carried.Count)") }
  $meta = @(@('分析師共識', 'Yahoo Finance 彙整的分析師評級分布、平均評級與目標價'), @('個別機構評級', 'Yahoo Finance 的評級異動紀錄，每家機構只取一年內最新一筆；台股只有同時在美國掛牌的公司查得到，評的是美國存託憑證（美元）'))
  $m = ($meta | ForEach-Object { '{"label":' + (ConvertTo-JsonText $_[0]) + ',"value":' + (ConvertTo-JsonText $_[1]) + '}' }) -join ','
  $text = '{"rows":[' + "`n" + ($rows -join ",`n") + "`n" + '],"meta":[' + $m + ']}'; [void]($text | ConvertFrom-Json)
  $path = Join-Path $OutDir 'ratings.json'; [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $false))
  [ordered]@{ ok = $true; asOf = [int]$now.ToOffset([TimeSpan]::FromHours(8)).ToString('yyyyMMdd', $inv); rows = $rows.Count; namedCalls = $named; file = $path; bytes = (Get-Item $path).Length; sha256 = (Get-FileHash $path -Algorithm SHA256).Hash.ToLower(); warnings = @($warn) }
}

# ---------- Cross-market figures ----------
. (Join-Path $PSScriptRoot 'macro.ps1')
. (Join-Path $PSScriptRoot 'stocks.ps1')
# ---------- Every stock of Taiwan, more coins, every larger company of the United States ----------
. (Join-Path $PSScriptRoot 'wide.ps1')

$script:twLists = $null; $script:coinLists = $null; $script:spy = $null; $script:facts = @{}; $script:dayMaps = @{}
$script:closes = [ordered]@{}; $script:otcCodes = @{}; $script:splits = @{}; $script:divs = @{}; $script:exNext = @{}
if ($LoadOnly) { return }
$keep = Join-Path $OutDir 'last-good'; if (-not (Test-Path $keep)) { New-Item -ItemType Directory -Path $keep -Force | Out-Null }
$OutDir = (Resolve-Path $OutDir).Path; $summary = Join-Path $OutDir 'summary.json'; if (Test-Path $summary) { Remove-Item $summary -Force }
foreach ($m in $Only + @(if ($Only -contains 'wide') { 'bars' }) + @(if ($Only -contains 'uswide') { 'usbars' })) { $p = Join-Path $OutDir "$m.json"; if (Test-Path $p) { Move-Item $p (Join-Path $keep "$m.json") -Force } }
$cls = [IO.File]::ReadAllText($classFile, [Text.Encoding]::UTF8) | ConvertFrom-Json
$ixFine = Get-Index $cls.fine; $ixTheme = Get-Index $cls.theme; $ixGroup = Get-Index $cls.group; $ixCoin = Get-Index $cls.crypto
try { $ixOwn = Read-Own $ownFile } catch { $ownFault = "themes.json could not be read, its themes are left out: $($_.Exception.Message)" }
$built = if ($cls.builtAt) { [DateTime]::ParseExact([string]$cls.builtAt, 'yyyy-MM-dd', $inv) } else { (Get-Item $classFile).LastWriteTimeUtc }
$result = [ordered]@{ generatedAt = $stamp; classesAgeDays = [int]([DateTime]::UtcNow - $built).TotalDays; markets = [ordered]@{} }
foreach ($m in @(@('tw', { Update-Tw }), @('us', { Update-Us }), @('crypto', { Update-Crypto }), @('coins', { Update-Coins }), @('ratings', { Update-Ratings }), @('macro', { Update-Macro }), @('wide', { Update-Wide }), @('uswide', { Update-UsWide }), @('history', { Update-History }))) {
  if ($Only -notcontains $m[0]) { continue }
  $begun = $watch.Elapsed.TotalSeconds
  try { $result.markets[$m[0]] = & $m[1] } catch { $result.markets[$m[0]] = [ordered]@{ ok = $false; reason = $_.Exception.Message } }
  $result.markets[$m[0]].seconds = [int]($watch.Elapsed.TotalSeconds - $begun)
  # written after every market, so a run that is stopped half-way still says what it got
  $json = $result | ConvertTo-Json -Depth 6; [IO.File]::WriteAllText($summary, $json, (New-Object Text.UTF8Encoding $false))
}
$json
