# Installs the packed program, opens it, and removes it again. It changes the current user's Start menu and registry, so GitHub runs it on a throwaway machine (.github/workflows/test.yml).
# Run it only after desktop/build.sh. It refuses to run when the program is already installed.
$ErrorActionPreference = 'Stop'
$programs = Join-Path $env:LOCALAPPDATA 'Programs'; $link = 'HKCU:\Software\Classes\swing-radar'
function Find-Program { Get-ChildItem $programs -Recurse -Filter 'SwingRadar.exe' -ErrorAction SilentlyContinue | Select-Object -First 1 }
function Confirm-That([string]$What, $Ok) { if (-not $Ok) { throw "FAIL  $What" }; "ok    $What" }
function Wait-For([string]$What, [scriptblock]$Test) { foreach ($i in 1..120) { $r = try { & $Test } catch {}; if ($r) { return Confirm-That $What $true }; Start-Sleep -Milliseconds 500 }; throw "FAIL  $What" }

if (Find-Program) { throw 'The program is already installed on this computer. Remove it first.' }
$setup = @(Get-ChildItem (Join-Path $PSScriptRoot 'out') -Filter '*.exe'); Confirm-That 'there is one installer' ($setup.Count -eq 1)
$version = (Get-Content (Join-Path (Split-Path $PSScriptRoot -Parent) 'VERSION')).Trim(); Confirm-That "it is version $version" ($setup[0].Name -eq "Swing-Radar-Setup-$version.exe")

Confirm-That 'it installs without questions' ((Start-Process $setup[0].FullName '/S' -Wait -PassThru).ExitCode -eq 0)
$exe = Find-Program; Confirm-That 'the program is in place' $exe
Confirm-That 'the program carries the version' ($exe.VersionInfo.FileVersion -like "$version*")
$shell = New-Object -ComObject Shell.Application # WScript.Shell cannot read a shortcut with a Chinese name on an English Windows
$shortcuts = { @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop') | ForEach-Object { Get-ChildItem $_ -Recurse -Filter '*.lnk' } | Where-Object { $shell.Namespace($_.DirectoryName).ParseName($_.Name).GetLink.Path -eq $exe.FullName }) }
Confirm-That 'there are shortcuts in the Start menu and on the desktop' ((& $shortcuts).Count -eq 2)

$port = 9333
$app = Start-Process $exe.FullName "--remote-debugging-port=$port" -PassThru
Wait-For 'the page opens' { @(Invoke-RestMethod "http://127.0.0.1:$port/json") | Where-Object { $_.url -like 'app://radar/*' -and $_.title -like '*Swing Radar' } }
Wait-For 'links from the browser lead to the program' { (Get-ItemProperty "$link\shell\open\command").'(default)' -eq "`"$($exe.FullName)`" -- `"%1`"" }
$again = Start-Process $exe.FullName '-- swing-radar://login/x' -PassThru; Confirm-That 'a second start hands over to the first and ends' ($again.WaitForExit(20000))
Confirm-That 'the first is still open' (-not $app.HasExited)
$app.CloseMainWindow() | Out-Null; Confirm-That 'closing the window ends the program' ($app.WaitForExit(20000))

$remove = Get-ChildItem $exe.DirectoryName -Filter 'Uninstall*.exe'
Start-Process $remove.FullName '/S' -Wait
Wait-For 'the program is removed' { -not (Test-Path $exe.FullName) }
Wait-For 'the shortcuts are removed' { (& $shortcuts).Count -eq 0 }
Wait-For 'the link is removed' { -not (Test-Path $link) }
'all passed'
