# Wraps every page file in site/ as a store document: build/<name>.json holding {"text": ...}. params.json is written as is.
$root = Split-Path $PSScriptRoot -Parent; $out = Join-Path $root 'build'; $utf8 = New-Object Text.UTF8Encoding $false
if (-not (Test-Path $out)) { New-Item -ItemType Directory -Path $out | Out-Null }
foreach ($f in Get-ChildItem (Join-Path $root 'site') -File) {
  $t = [IO.File]::ReadAllText($f.FullName, [Text.Encoding]::UTF8)
  $j = if ($f.Name -eq 'params.json') { $t } else { @{ text = $t } | ConvertTo-Json -Compress }
  $to = Join-Path $out $(if ($f.Name -eq 'params.json') { 'params.json' } else { "$($f.Name).json" })
  [IO.File]::WriteAllText($to, $j, $utf8); '{0}: {1:N0} bytes' -f $f.Name, (Get-Item $to).Length
}