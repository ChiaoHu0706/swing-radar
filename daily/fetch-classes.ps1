# Builds classes.json next to this script: industry, theme and corporate-group membership.
# Sources: Yahoo TW class pages (electronics sub-industries, themes, corporate groups), Yahoo search (US sector / industry), CoinGecko categories.
# A list that comes back empty keeps its members from the present classes.json. Without -UsSymbols the US names stay as they are.
param([string]$OutDir = $PSScriptRoot, [string[]]$UsSymbols = @())
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$limit = @{ TimeoutSec = 40 }; if ((Get-Command Invoke-WebRequest).Parameters.ContainsKey('OperationTimeoutSeconds')) { $limit.OperationTimeoutSeconds = 40 }
if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir | Out-Null }
function Get-Text([string]$Url, [int]$Wait = 900) {
  for ($i = 1; $i -le 4; $i++) {
    try { $r = Invoke-WebRequest -Uri $Url -UserAgent 'Mozilla/5.0' -UseBasicParsing @limit; return [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray()) }
    catch { if ($i -eq 4) { throw }; Start-Sleep -Milliseconds ($Wait * $i) }
  }
}
function Get-Members([string]$Label, [string]$Category) {
  $l = [Uri]::EscapeDataString($Label); $c = [Uri]::EscapeDataString($Category); $out = @(); $off = 0
  do {
    $t = Get-Text "https://tw.stock.yahoo.com/_td-stock/api/resource/StockServices.getClassQuotes;category=$c;categoryLabel=$l;categoryName=$c;offset=$off"
    $page = @([regex]::Matches($t, '"symbol":"(\d{4})\.TWO?"') | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique)
    $out += $page
    $next = [regex]::Match($t, '"nextOffset":"?(\d+)'); $off = if ($next.Success) { [int]$next.Groups[1].Value } else { 0 }
    Start-Sleep -Milliseconds 120
  } while ($off -gt 0 -and $page.Count -gt 0 -and $off -lt 400)
  @($out | Select-Object -Unique)
}
$page = Get-Text 'https://tw.stock.yahoo.com/class'
$cats = [regex]::Matches($page, 'class-quote\?category=([^"\\]+)') | ForEach-Object { [Uri]::UnescapeDataString($_.Groups[1].Value.Replace('&amp;', '&')) } | Select-Object -Unique |
  ForEach-Object { $i = $_.LastIndexOf('&categoryLabel='); [pscustomobject]@{ name = $_.Substring(0, $i); label = $_.Substring($i + 15) } }
# Themes still traded as themes today; dated product lists (HomePod, Switch and so on) are left out.
$themes = 'AI人工智慧', '雲伺服器', '半導體設備', '矽智財(IP)', '功率半導體', '低軌衛星', '5G', '電動車/油電車', '機器人/智慧機械', '國防自主', '無人機', '風力發電/離岸風電', '航空/航太', 'Mini LED', '台積電', 'iPhone', 'Tesla', '智慧醫療'
$file = Join-Path $OutDir 'classes.json'; $old = $null; if (Test-Path $file) { $old = [IO.File]::ReadAllText($file, [Text.Encoding]::UTF8) | ConvertFrom-Json }; $kept = @()
$tw = @{ fine = [ordered]@{}; theme = [ordered]@{}; group = [ordered]@{} }
foreach ($c in $cats) {
  $kind = switch ($c.label) { '電子產業' { 'fine' } '集團股' { 'group' } '概念股' { if ($themes -contains $c.name) { 'theme' } } }
  if ($kind) { $m = @(Get-Members $c.label $c.name); if (-not $m.Count -and $old -and $old.$kind.($c.name)) { $m = @($old.$kind.($c.name)); $kept += $c.name }; $tw[$kind][$c.name] = $m }
}
if ($tw.fine.Count -lt 10 -or $tw.group.Count -lt 20) { throw "class page looks short: $($tw.fine.Count) sub-industries, $($tw.group.Count) groups; classes.json not changed" }
$us = [ordered]@{}; if ($old) { foreach ($p in $old.us.PSObject.Properties) { $us[$p.Name] = @($p.Value) } }
foreach ($s in $UsSymbols) {
  try { $q = (Get-Text ("https://query1.finance.yahoo.com/v1/finance/search?q={0}&quotesCount=10&newsCount=0" -f [Uri]::EscapeDataString($s)) | ConvertFrom-Json).quotes | Where-Object { $_.symbol -eq $s } | Select-Object -First 1; if ($q.sector) { $us[$s] = @([string]$q.sector, [string]$q.industry) } } catch {}
}
# Each refusal costs 90 seconds of waiting: after two of them the rest keep their old members without asking
$cg = [ordered]@{}; $refused = 0
foreach ($id in 'meme-token', 'centralized-exchange-token-cex', 'privacy-coins', 'oracle', 'layer-2', 'layer-1', 'decentralized-finance-defi', 'artificial-intelligence', 'depin', 'real-world-assets-rwa', 'payment-solutions') {
  if ($refused -lt 2) { Start-Sleep -Seconds 5; try { $cg[$id] = @((Get-Text "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=$id&order=market_cap_desc&per_page=100&page=1" 15000 | ConvertFrom-Json) | ForEach-Object { $_.symbol.ToUpper() } | Select-Object -Unique) } catch { $refused++; "coingecko $id failed: $($_.Exception.Message)" } }
  if (-not $cg[$id] -and $old -and $old.crypto.$id) { $cg[$id] = @($old.crypto.$id); $kept += $id }
}
$json = [ordered]@{ builtAt = [DateTime]::UtcNow.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture); fine = $tw.fine; theme = $tw.theme; group = $tw.group; us = $us; crypto = $cg } | ConvertTo-Json -Depth 5 -Compress
[IO.File]::WriteAllText("$file.tmp", $json, (New-Object Text.UTF8Encoding $false)); Move-Item "$file.tmp" $file -Force
if ($kept.Count) { "kept from the previous file: $($kept -join ', ')" }
"fine {0}, theme {1}, group {2}, us {3}, crypto {4}" -f $tw.fine.Count, $tw.theme.Count, $tw.group.Count, $us.Count, $cg.Count
"empty: " + ((@($tw.fine, $tw.theme, $tw.group) | ForEach-Object { $_.GetEnumerator() } | Where-Object { $_.Value.Count -eq 0 } | ForEach-Object { $_.Key }) -join ', ')
"themes: " + (($tw.theme.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value.Count)" }) -join ' ')
"groups: " + (($tw.group.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value.Count)" }) -join ' ')
"us industries: " + (($us.Values | ForEach-Object { $_[0] + '/' + $_[1] } | Group-Object | Sort-Object Count -Descending | ForEach-Object { "$($_.Name)=$($_.Count)" }) -join ' | ')
