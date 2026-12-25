# Checks that Windows PowerShell 5.1 (where the script was written) and PowerShell 7 on Linux (where it runs) read the same answers the same way.
# fixtures.json holds 14 real answers of the main sources, recorded once, and the result Windows PowerShell made of each. Two number series check the rounding.
#   test-engine.ps1            compares with the stored results
#   test-engine.ps1 -Record    fetches new answers and stores the results of this engine (run it in Windows PowerShell 5.1)
param([switch]$Record)
. (Join-Path $PSScriptRoot 'market-update.ps1') -OutDir ([IO.Path]::GetTempPath()) -LoadOnly
$file = Join-Path $PSScriptRoot 'fixtures.json'
function Get-Hash([string]$s) { $h = [Security.Cryptography.SHA256]::Create(); ([BitConverter]::ToString($h.ComputeHash([Text.Encoding]::UTF8.GetBytes($s))) -replace '-', '').ToLower() }
function Join-Table($t) { (@($t.GetEnumerator() | ForEach-Object { '{0}={1}' -f $_.Key, ([double]$_.Value).ToString('0.######', $inv) }) | Sort-Object { [string]$_ } -Culture 'en-US') -join ',' }
$clock = [DateTimeOffset]::new(2026, 12, 25, 3, 0, 0, [TimeSpan]::Zero)

# One answer -> the text the page would get from it
$read = @{
  chart   = { param($b) $y = ConvertFrom-Yahoo ([Text.Encoding]::UTF8.GetString($b) | ConvertFrom-Json) $clock; (Get-RowJson ([ordered]@{ symbol = 'X'; name = $y.name; full = (Get-PlainName $y.long); weight = 12.3456789; bench = $false; none = $null }) $y.bars) + '|' + $y.quoteDay + '|' + $y.quoteTime + '|' + (@($y.splits | ForEach-Object { $_.day + ':' + $_.ratio.ToString('R', $inv) }) -join ',') }
  ratings = { param($b) $r = ConvertFrom-Ratings ([Text.Encoding]::UTF8.GetString($b) | ConvertFrom-Json) 300 $clock @(@{ day = '20260601'; ratio = 2.0 }) $true; (@($r.fields.Keys | ForEach-Object { "$_=" + $(if ($_ -eq 'key') { $r.fields[$_] } else { ConvertTo-JsonNum $r.fields[$_] }) }) -join ',') + '|' + ($r.calls -join ',') }
  klines  = { param($b) $l = New-Bars; foreach ($x in ([Text.Encoding]::UTF8.GetString($b) | ConvertFrom-Json)) { $l.d.Add([DateTimeOffset]::FromUnixTimeMilliseconds([long]$x[0]).ToString('yyyyMMdd', $inv)); $l.o.Add((Format-Coin $x[1])); $l.h.Add((Format-Coin $x[2])); $l.l.Add((Format-Coin $x[3])); $l.c.Add((Format-Coin $x[4])); $l.v.Add([Math]::Round([double]::Parse($x[7], $inv) / 1000).ToString('0', $inv)) }; Get-RowJson ([ordered]@{ symbol = 'X' }) $l }
  ssga    = { param($b) $script:answer = $b; $r = Read-Ssga 'dia'; $r.asOf + '|' + (Join-Table $r.weights) }
  invesco = { param($b) $script:answer = $b; $r = Read-Invesco 'SOXQ' 'ticker'; $r.asOf + '|' + (Join-Table $r.weights) }
  twse    = { param($b) $rows = [Text.Encoding]::UTF8.GetString($b).Trim() -split '\r?\n' | Select-Object -Skip 1 | ConvertFrom-Csv -Header date, code, name, shares, value, open, high, low, close, chg, deals; (@($rows | ForEach-Object { (ConvertFrom-RocDate $_.date), $_.code, $_.name.Trim(), (ConvertTo-Num $_.close).ToString($inv), (ConvertTo-Num $_.value).ToString($inv) -join ' ' }) -join ',') }
  company = { param($b) (@(foreach ($r in ([Text.Encoding]::UTF8.GetString($b) | ConvertFrom-Json)) { $p = @($r.PSObject.Properties); $p[1].Value.Trim(), (ConvertTo-Num $p[$p.Count - 1].Value).ToString($inv), $p[5].Value, ([string]$p[27].Value).Trim() -join ' ' }) -join ',') }
  coins   = { param($b) (@(foreach ($c in ([Text.Encoding]::UTF8.GetString($b) | ConvertFrom-Json)) { $c.symbol.ToUpper(), $c.name, ([double]$c.current_price).ToString('R', $inv), ([double]$c.market_cap).ToString('0', $inv) -join ' ' }) -join ',') }
  prices  = { param($b) $x = 7.0; (@(1..3000 | ForEach-Object { $x = ($x * 48271) % 2147483647; $p = [Math]::Pow(10, ($x % 9000) / 1000 - 4); Format-Price $p; Format-Coin $p }) -join ',') }
  halves  = { param($b) (@(0..4000 | ForEach-Object { Format-Price (1 + $_ / 200.0); Format-Price (100 + $_ * 0.005) }) -join ',') }
}

$bad = 0
if ($Record) {
  $src = [ordered]@{
    'chart 2330.TW' = 'https://query1.finance.yahoo.com/v8/finance/chart/2330.TW?range=3mo&interval=1d&events=split'; 'chart 5347.TWO' = 'https://query1.finance.yahoo.com/v8/finance/chart/5347.TWO?range=3mo&interval=1d&events=split'
    'chart WDC' = 'https://query1.finance.yahoo.com/v8/finance/chart/WDC?range=2y&interval=1d&events=split'; 'chart ^GSPC' = 'https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?range=3mo&interval=1d&events=split'
    'klines BTC' = 'https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=40'; 'klines DOGE' = 'https://data-api.binance.vision/api/v3/klines?symbol=DOGEUSDT&interval=1d&limit=40'; 'klines SHIB' = 'https://data-api.binance.vision/api/v3/klines?symbol=SHIBUSDT&interval=1d&limit=40'
    'ssga dia' = 'https://www.ssga.com/us/en/intermediary/library-content/products/fund-data/etfs/us/holdings-daily-us-en-dia.xlsx'; 'invesco soxq' = 'https://dng-api.invesco.com/cache/v1/accounts/en_US/shareclasses/46138G615/holdings/fund?idType=cusip&interval=monthly&productType=ETF'
    'twse day' = 'https://www.twse.com.tw/exchangeReport/STOCK_DAY_ALL?response=open_data'; 'company list' = 'https://openapi.twse.com.tw/v1/opendata/t187ap03_L'
    'coins top' = 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=20&page=1'
  }
  $all = @(foreach ($k in $src.Keys) {
    $b = Get-Bytes $src[$k]
    # the long lists are cut to a sample
    if ($k -eq 'twse day') { $b = [Text.Encoding]::UTF8.GetBytes((@([Text.Encoding]::UTF8.GetString($b) -split '\r?\n')[0..60]) -join "`r`n") }
    if ($k -eq 'company list') { $t = [Text.Encoding]::UTF8.GetString($b); $at = 0; foreach ($i in 1..12) { $at = $t.IndexOf('}', $at + 1) }; $b = [Text.Encoding]::UTF8.GetBytes($t.Substring(0, $at + 1) + ']') }
    [ordered]@{ name = $k; kind = $k.Split(' ')[0]; data = $b }
  })
  $web = New-Client; try { [void]$web.GetAsync('https://fc.yahoo.com/').Result } catch {}; $crumb = $web.GetStringAsync('https://query1.finance.yahoo.com/v1/test/getcrumb').Result
  foreach ($s in 'TSM', 'WDC') { $all += [ordered]@{ name = "ratings $s"; kind = 'ratings'; data = $web.GetByteArrayAsync("https://query1.finance.yahoo.com/v10/finance/quoteSummary/$s`?modules=upgradeDowngradeHistory,recommendationTrend,financialData&crumb=$([Uri]::EscapeDataString($crumb))").Result } }
  $all += [ordered]@{ name = 'prices'; kind = 'prices'; data = [byte[]]@() }; $all += [ordered]@{ name = 'halves'; kind = 'halves'; data = [byte[]]@() }
} else {
  $all = @(foreach ($f in ([IO.File]::ReadAllText($file, [Text.Encoding]::UTF8) | ConvertFrom-Json)) {
    $m = New-Object IO.MemoryStream; if ($f.gz) { $g = New-Object IO.Compression.GZipStream((New-Object IO.MemoryStream(, [Convert]::FromBase64String($f.gz))), [IO.Compression.CompressionMode]::Decompress); $g.CopyTo($m); $g.Close() }
    [ordered]@{ name = $f.name; kind = $f.kind; data = $m.ToArray(); want = $f.want }
  })
}
# From here on nothing goes to the network: the two readers that fetch for themselves get the stored answer
function Get-Bytes { , [byte[]]$script:answer }
$out = @(foreach ($f in $all) {
  $kind = @{ company = 'company'; coins = 'coins'; twse = 'twse' }[$f.kind]; if (-not $kind) { $kind = $f.kind }
  $text = try { [string](& $read[$kind] $f.data) } catch { "threw $($_.Exception.Message)" }; $hash = Get-Hash $text
  if ($Record) {
    $m = New-Object IO.MemoryStream; $g = New-Object IO.Compression.GZipStream($m, [IO.Compression.CompressionMode]::Compress); $g.Write($f.data, 0, $f.data.Length); $g.Close()
    '{"name":"' + $f.name + '","kind":"' + $kind + '","want":"' + $hash + '","gz":"' + $(if ($f.data.Length) { [Convert]::ToBase64String($m.ToArray()) }) + '"}'
    Write-Host ('{0,-16} {1,8} bytes  {2}  {3}' -f $f.name, $f.data.Length, $hash.Substring(0, 12), $text.Substring(0, [Math]::Min(110, $text.Length)))
  } elseif ($hash -eq $f.want) { "ok    $($f.name)" } else { $bad++; "FAIL  $($f.name): $($text.Substring(0, [Math]::Min(300, $text.Length)))" }
})
if ($Record) { [IO.File]::WriteAllText($file, "[`n" + ($out -join ",`n") + "`n]", (New-Object Text.UTF8Encoding $false)); "fixtures.json $((Get-Item $file).Length) bytes" } else { $out; "engine $($PSVersionTable.PSVersion): $bad of $($all.Count) differ"; exit $bad }
