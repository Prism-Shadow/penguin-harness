# Run removal in the Windows PowerShell host the installer uses. The test
# harness (PowerShell 7) can create paths that exceed its legacy limit.
param([string]$Temp, [string]$Build)
$ErrorActionPreference = 'Stop'
$hostExe = "$env:SystemRoot/System32/WindowsPowerShell/v1.0/powershell.exe"
$program = Join-Path $Temp 'program long paths'
$uninstaller = 'Uninstall PenguinHarness.exe'
$deep = 'resources\app\plugins\node_modules\@penguinharness\rsi-workbench\seeds\penguinharness-benchmark-gdpevo-essential-engineering-portfolio-analytics-train\CASE-005-engineering-portfolio-analytics-train-005\statement\README.md'
$first = Join-Path $program $deep
if ($first.Length -lt 260) { throw 'The fixture must exceed MAX_PATH.' }
$last = Join-Path $program 'locked.txt'
$personal = Join-Path $program 'personal.txt'
$inventory = Join-Path $Temp 'installed.txt'
$argsBase = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File',
    "$Build/windows-remove-program.ps1", '-ProgramDirectory', $program)
$argsUpdate = $argsBase + @('-Inventory', $inventory, '-Update')
$null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($first))
[IO.File]::WriteAllText($first, 'before')
[IO.File]::WriteAllText($last, 'locked')
[IO.File]::WriteAllText($personal, 'personal')
[IO.File]::WriteAllLines($inventory, [string[]]@($deep, 'locked.txt'))

# If the second file cannot move, the first must be readable at its original name.
$handle = [IO.File]::Open($last, 'Open', 'Read', 'None')
try {
    & $hostExe @argsUpdate 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0 -or [IO.File]::ReadAllText($first) -ne 'before') {
        throw 'A failed update did not restore the deep file.'
    }
} finally { $handle.Dispose() }
& $hostExe @argsUpdate
if ($LASTEXITCODE -ne 0 -or [IO.File]::Exists($first) -or [IO.File]::Exists($last) -or
    [IO.File]::ReadAllText($personal) -ne 'personal' -or
    [IO.Directory]::GetDirectories($program).Length) {
    throw 'The update left program files or removed a personal file.'
}

# Match only the exact previous archive plus its separately shipped uninstaller.
$null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($first))
[IO.File]::WriteAllText($first, 'before')
[IO.File]::WriteAllText("$program\$uninstaller", 'uninstaller')
[IO.File]::WriteAllText("$program\PenguinHarness.exe", 'app')
$bytes = [Text.Encoding]::UTF8.GetBytes("PenguinHarness.exe`n$deep")
$hash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes))
$argsOld = $argsBase + @('-ExpectedHash', $hash, '-Uninstaller', $uninstaller, '-Update')
& $hostExe @argsOld
if ($LASTEXITCODE -ne 10 -or [IO.File]::ReadAllText($first) -ne 'before' -or
    [IO.File]::ReadAllText($personal) -ne 'personal') {
    throw 'An unknown installation was changed.'
}
[IO.File]::Delete($personal)
& $hostExe @argsOld
if ($LASTEXITCODE -ne 0 -or [IO.Directory]::GetFileSystemEntries($program).Length) {
    throw 'An exact old installation could not be replaced.'
}

# An installed subdirectory can have become a junction since installation.
$outside = Join-Path $Temp 'outside'
$null = [IO.Directory]::CreateDirectory($outside)
[IO.File]::WriteAllText("$outside\keep.txt", 'unrelated')
$link = Join-Path $program 'redirect'
$null = New-Item -ItemType Junction -Path $link -Target $outside
try {
    [IO.File]::WriteAllText($inventory, 'redirect\keep.txt')
    & $hostExe @argsUpdate 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0 -or [IO.File]::ReadAllText("$outside\keep.txt") -ne 'unrelated') {
        throw 'Removal accepted a redirected program directory.'
    }
} finally { [IO.Directory]::Delete($link) }
$global:LASTEXITCODE = 0
