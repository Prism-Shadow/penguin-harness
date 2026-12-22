# Windows PowerShell 5.1's System.IO may reject long names even on Windows 11.
# Normalize the program root once, then use extended paths for every descendant.
param(
    [Parameter(Mandatory)][string]$ProgramDirectory,
    [Parameter(Mandatory,ParameterSetName='Uninstall')][string]$Inventory,
    [Parameter(Mandatory,ParameterSetName='Upgrade')][string]$ExpectedHash,
    [Parameter(Mandatory,ParameterSetName='Upgrade')][string]$Uninstaller,
    [Parameter(ParameterSetName='Uninstall')]
    [Parameter(Mandatory,ParameterSetName='Upgrade')][switch]$Update
)
$ErrorActionPreference = 'Stop'

# Compile away from the native System.dll in the NSIS plugin directory.
$framework = [Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory()
$savedDirectory = [Environment]::CurrentDirectory
Push-Location -LiteralPath $framework
try {
    [Environment]::CurrentDirectory = $framework
    Add-Type -Path "$PSScriptRoot\ProgramFiles.cs"
} finally {
    [Environment]::CurrentDirectory = $savedDirectory
    Pop-Location
}

if ($ExpectedHash) {
    # A different inventory belongs to the installed version's own uninstaller.
    $files = [PenguinProgramFiles]::Installed($ProgramDirectory, $Uninstaller, $ExpectedHash)
    if (!$files) { exit 10 }
} else {
    $files = [IO.File]::ReadAllLines($Inventory, [Text.Encoding]::UTF8)
}
[PenguinProgramFiles]::Remove($ProgramDirectory, $files, $Update.IsPresent)
