# Packs daily\ for the cloud task. Writes to build\cloud\:
#   program.json, tests.json  the documents updater/program and updater/tests
#   state.json                the first updater/state (classification, index members, splits); later the cloud task keeps it
#   prompt.txt                the task's instructions with the sha256 of the program filled in
# The cloud task runs a program only when its sha256 is the one in its instructions, so both change together.
$ErrorActionPreference = 'Stop'; $utf8 = New-Object Text.UTF8Encoding $false
$root = Split-Path $PSScriptRoot -Parent; $daily = Join-Path $root 'daily'; $out = Join-Path $root 'build\cloud'; New-Item -ItemType Directory -Path $out -Force | Out-Null
$version = [IO.File]::ReadAllText((Join-Path $root 'VERSION')).Trim()
function Read-Raw([string]$Path) { $utf8.GetString([IO.File]::ReadAllBytes($Path)) }
function ConvertTo-Text([string]$s) { ConvertTo-Json -InputObject $s -Compress }
function Get-Sha([string]$s) { ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($utf8.GetBytes($s))) -replace '-', '').ToLower() }
function Write-Bundle([string]$Name, [string[]]$Files, [string]$Note) {
  $b = '{' + (@($Files | ForEach-Object { (ConvertTo-Text $_) + ':' + (ConvertTo-Text (Read-Raw (Join-Path $daily $_))) }) -join ',') + '}'; $sha = Get-Sha $b
  $doc = '{"version":' + (ConvertTo-Text $version) + ',"note":' + (ConvertTo-Text $Note) + ',"sha256":"' + $sha + '","bundle":' + (ConvertTo-Text $b) + '}'
  [IO.File]::WriteAllText((Join-Path $out "$Name.json"), $doc, $utf8); Write-Host ('{0,-8} {1,7} bytes  {2}' -f $Name, $utf8.GetByteCount($doc), $sha); $sha
}
$program = Write-Bundle 'program' @('cloud.py', 'market-update.ps1', 'macro.ps1', 'stocks.ps1', 'wide.ps1', 'fetch-classes.ps1', 'themes.json') '每日更新的程式，由雲端排程讀取執行。頁面本身不使用這份文件。'
$tests = Write-Bundle 'tests' @('test-engine.ps1', 'test-update.ps1', 'fixtures.json') '每日更新程式的測試，改版時才會用到。頁面本身不使用這份文件。'
$state = '{"classes":' + (ConvertTo-Text (Read-Raw (Join-Path $daily 'classes.json'))) + ',"weights":' + (ConvertTo-Text (Read-Raw (Join-Path $daily 'index-weights.json'))) + ',"splits":' + (ConvertTo-Text (Read-Raw (Join-Path $root 'data\splits.json'))) + '}'
[IO.File]::WriteAllText((Join-Path $out 'state.json'), $state, $utf8); Write-Host ('{0,-8} {1,7} bytes' -f 'state', $utf8.GetByteCount($state))
$prompt = (Read-Raw (Join-Path $daily 'task-prompt.md')).Replace('{{PROGRAM_SHA}}', $program).Replace("`r`n", "`n").Trim(); if ($prompt -match '\{\{') { throw 'a placeholder is left in the prompt' }
[IO.File]::WriteAllText((Join-Path $out 'prompt.txt'), $prompt, $utf8); Write-Host "prompt   $($prompt.Length) characters"
