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
Wait-For 'the window is visible' { $app.Refresh(); $app.MainWindowHandle -ne 0 } # a moment after the page. Before that there is no window to close
Wait-For 'links from the browser lead to the program' { (Get-ItemProperty "$link\shell\open\command").'(default)' -eq "`"$($exe.FullName)`" -- `"%1`"" }
$again = Start-Process $exe.FullName '-- swing-radar://login/x' -PassThru; Confirm-That 'a second start hands over to the first and ends' ($again.WaitForExit(20000))
Confirm-That 'the first is still open' (-not $app.HasExited)
Confirm-That 'closing the window ends the program' ($app.CloseMainWindow() -and $app.WaitForExit(20000))

# This is how people get a newer version: they run its installer without removing the old one
$mark = Join-Path $env:APPDATA 'swing-radar-desktop\mark'; Set-Content $mark 'x'
$left = Join-Path $exe.DirectoryName 'left-over'; Set-Content $left 'x' # both copies are the same version, so this tells whether the files were really replaced
$update = Start-Process $setup[0].FullName '/S' -PassThru; $null = $update.Handle # without the handle the exit code is lost. No -Wait: a question on the screen would wait for ever
Confirm-That 'it installs over an earlier copy' ($update.WaitForExit(180000) -and $update.ExitCode -eq 0 -and (Test-Path $exe.FullName) -and -not (Test-Path $left))
Confirm-That 'the data is still there' (Test-Path $mark)
Confirm-That 'there are still two shortcuts' ((& $shortcuts).Count -eq 2)

$remove = Get-ChildItem $exe.DirectoryName -Filter 'Uninstall*.exe'
$end = Start-Process $remove.FullName '/S' -Wait -PassThru
try { Wait-For 'the program is removed' { -not (Test-Path $exe.FullName) } } catch { # failed once in about 100 runs without a visible reason, so this tells what is left
  "the uninstaller ended with $($end.ExitCode). Left: $((Get-ChildItem $exe.DirectoryName -Recurse -File).Name -join ', '). Running: $((Get-Process | Where-Object Path -like "$($exe.DirectoryName)*").Name -join ', ')"; throw
}
Wait-For 'the shortcuts are removed' { (& $shortcuts).Count -eq 0 }
Wait-For 'the link is removed' { -not (Test-Path $link) }
'all passed'
