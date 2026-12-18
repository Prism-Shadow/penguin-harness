# Hermetic Windows installer tests with tiny fixtures: offline upgrade rollback, canonical
# bundle installs (local, sibling and online), both checksum layers, no-fallback failures, and
# pre-0.1.6 legacy archives from pinned versions.
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$Installer = Join-Path $RepoRoot "install.ps1"
$WorkDir = Join-Path ([IO.Path]::GetTempPath()) "penguin-installer-tests-$PID"
$OriginalPath = $env:Path
$OriginalOs = $env:OS
$OriginalDownloadBaseUrl = $env:PENGUIN_DOWNLOAD_BASE_URL
$OriginalDownloadFallbackBaseUrl = $env:PENGUIN_DOWNLOAD_FALLBACK_BASE_URL
$OriginalDownloadSource = $env:PENGUIN_DOWNLOAD_SOURCE
$OriginalDownloadSpeedProbe = $env:PENGUIN_DOWNLOAD_SPEED_PROBE
$OriginalArchive = $env:PENGUIN_ARCHIVE
$OriginalInstallDir = $env:PENGUIN_INSTALL_DIR
$OriginalVersion = $env:PENGUIN_VERSION
$Fixture = @{
  Requests = [Collections.Generic.List[string]]::new()
  Ranges = [Collections.Generic.List[long]]::new()
  Mode = "canonical"
  GoodBundle = $null
  BadInnerBundle = $null
  LegacyArchive = $null
  Installer = $Installer
  Probe64 = $null
  Probe64Hash = $null
  Probe1M = $null
  Probe1MHash = $null
}
$global:PenguinInstallerFixture = $Fixture

function Assert-True([bool]$Condition, [string]$Message) {
  if (-not $Condition) { throw "test failure: $Message" }
}

function New-FixtureArchive([string]$Name, [bool]$Fails = $false) {
  $SourceDir = Join-Path $WorkDir "$Name-source"
  $PenguinDir = Join-Path $SourceDir "penguin"
  New-Item -ItemType Directory -Path (Join-Path $PenguinDir "bin") -Force | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $PenguinDir "lib\dist\codemode") -Force | Out-Null
  "// codemode worker fixture" | Set-Content -LiteralPath (Join-Path $PenguinDir "lib\dist\codemode\worker.js") -Encoding ascii
  [IO.File]::WriteAllBytes((Join-Path $PenguinDir "lib\dist\codemode\emscripten-module.wasm"), [byte[]]@(0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00))
  $VersionLines = if ($Fails) {
    @("echo fixture runtime failure 1>&2", "exit /b 42")
  } else {
    @("echo fixture-old", "exit /b 0")
  }
  @("@echo off", "if `"%~1`"==`"--version`" (") + $VersionLines + @(")", "exit /b 0") |
    Set-Content -LiteralPath (Join-Path $PenguinDir "bin\penguin.cmd") -Encoding ascii
  "fixture" | Set-Content -LiteralPath (Join-Path $PenguinDir "lib\fixture.txt") -Encoding ascii
  @{ schemaVersion = 1; target = "win32-x64" } | ConvertTo-Json -Compress |
    Set-Content -LiteralPath (Join-Path $PenguinDir "package-manifest.json") -Encoding ascii
  $Archive = Join-Path $WorkDir "$Name.zip"
  Compress-Archive -Path $PenguinDir -DestinationPath $Archive -CompressionLevel Fastest
  $Hash = (Get-FileHash -LiteralPath $Archive -Algorithm SHA256).Hash
  "$Hash  $([IO.Path]::GetFileName($Archive))" |
    Set-Content -LiteralPath "$Archive.sha256" -Encoding ascii
  return $Archive
}

# Serves release assets for the online cases. The new installer never inspects HTTP status
# codes, so failure modes are plain throws.
function global:Invoke-WebRequest {
  param(
    [Parameter(Mandatory = $true)][string]$Uri,
    [Parameter(Mandatory = $true)][string]$OutFile,
    [switch]$UseBasicParsing,
    [int]$TimeoutSec = 0,
    [switch]$Resume
  )
  $f = $global:PenguinInstallerFixture
  $f.Requests.Add($Uri)
  if ($f.Mode -eq "404") { throw "fixture 404: $Uri" }
  if ($f.Mode -eq "network") { throw "fixture network failure: $Uri" }
  if ($f.Mode -eq "primary-network" -and $Uri -like "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/*") {
    throw "fixture primary network failure"
  }
  if ($f.Mode -eq "forced-oss-payload" -and
      $Uri -like "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/*/penguin-*") {
    throw "fixture forced OSS payload failure"
  }
  if ($f.Mode -eq "forwarder-auto-github" -and $Uri -like "*/latest.json") {
    throw "fixture OSS metadata failure"
  }
  if ($f.Mode -eq "speed-probe-missing-manifest" -and $Uri -like "*/release-download-manifest.tsv") {
    throw "fixture missing release download manifest"
  }
  # 1 MiB in 6.0s is ~175 KB/s, under the 256 KB/s minimum; the mirror answering the same probe in
  # 5.0s is ~210 KB/s — faster than GitHub, but only 1.2x, short of the 1.5x switch ratio.
  if ($f.Mode -in @("speed-probe-oss-clearly-faster", "speed-probe-oss-not-worth-switching") -and
      $Uri -like "https://github.com/*/probe-1m.bin") {
    Start-Sleep -Milliseconds 6000
  }
  if ($f.Mode -eq "speed-probe-oss-not-worth-switching" -and $Uri -like "*aliyuncs.com/*/probe-1m.bin") {
    Start-Sleep -Milliseconds 5000
  }
  switch -Wildcard ($Uri) {
    "*/latest.json" {
      if ($f.Mode -eq "forwarder-invalid-metadata") {
        '{"schemaVersion":1,"tag":"../invalid","releaseBaseUrl":"https://example.invalid"}' |
          Set-Content -LiteralPath $OutFile -Encoding ascii
      } else {
        @{
          schemaVersion = 1
          tag = "v0.0.0-test"
          releaseBaseUrl = "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.0.0-test"
        } | ConvertTo-Json | Set-Content -LiteralPath $OutFile -Encoding ascii
      }
    }
    "*/release-download-manifest.tsv" {
      if ($f.Mode -like "speed-probe-*") {
        $AssetSize = 104857600
        @(
          "penguin-release-download-manifest`t1`tv0.0.0-test"
          "probe`tsmall`tprobe-64k.bin`t65536`t$($f.Probe64Hash)"
          "probe`tlarge`tprobe-1m.bin`t1048576`t$($f.Probe1MHash)"
          "asset`tpenguin-win32-x64.zip`t$AssetSize`t$((Get-FileHash -Algorithm SHA256 -LiteralPath $f.GoodBundle).Hash.ToLowerInvariant())"
        ) | Set-Content -LiteralPath $OutFile -Encoding ascii
      } else {
        throw "unexpected manifest request: $Uri"
      }
    }
    "*/probe-64k.bin" {
      Copy-Item -LiteralPath $f.Probe64 -Destination $OutFile
    }
    "*/probe-1m.bin" {
      Copy-Item -LiteralPath $f.Probe1M -Destination $OutFile
    }
    "*/install.ps1" {
      Copy-Item -LiteralPath $f.Installer -Destination $OutFile
    }
    "*/penguin-win32-x64.zip.sha256" {
      switch ($f.Mode) {
        "outer-sha-mismatch" {
          ("0" * 64) + "  penguin-win32-x64.zip" | Set-Content -LiteralPath $OutFile -Encoding ascii
        }
        "inner-sha-mismatch" { Copy-Item -LiteralPath "$($f.BadInnerBundle).sha256" -Destination $OutFile }
        "legacy" { Copy-Item -LiteralPath "$($f.LegacyArchive).sha256" -Destination $OutFile }
        default { Copy-Item -LiteralPath "$($f.GoodBundle).sha256" -Destination $OutFile }
      }
    }
    "*/penguin-win32-x64.zip" {
      # The connection drops half way through the bundle, from every source.
      if ($f.Mode -eq "cut") {
        $Bytes = [IO.File]::ReadAllBytes($f.GoodBundle)
        $Half = [int][Math]::Floor($Bytes.Length / 2)
        [IO.File]::WriteAllBytes($OutFile, $Bytes[0..($Half - 1)])
        throw "fixture connection reset: $Uri"
      }
      # -Resume as PowerShell 7 does it: append what lies past the partial file's end; a file
      # that is already whole is left alone.
      if ($Resume -and (Test-Path -LiteralPath $OutFile -PathType Leaf)) {
        $Bytes = [IO.File]::ReadAllBytes($f.GoodBundle)
        $Offset = (Get-Item -LiteralPath $OutFile).Length
        $f.Ranges.Add($Offset)
        if ($Offset -lt $Bytes.Length) {
          $Stream = [IO.File]::Open($OutFile, [IO.FileMode]::Append)
          try { $Stream.Write($Bytes, [int]$Offset, $Bytes.Length - [int]$Offset) } finally { $Stream.Dispose() }
        }
        return
      }
      switch ($f.Mode) {
        "inner-sha-mismatch" { Copy-Item -LiteralPath $f.BadInnerBundle -Destination $OutFile }
        "legacy" { Copy-Item -LiteralPath $f.LegacyArchive -Destination $OutFile }
        default { Copy-Item -LiteralPath $f.GoodBundle -Destination $OutFile }
      }
    }
    default { throw "unexpected fixture request: $Uri" }
  }
}

function Invoke-OnlineCase(
  [string]$Name,
  [string]$Mode,
  [string]$Version,
  [bool]$ShouldSucceed,
  [int]$ExpectedRequests,
  [string]$InstallerPath = "",
  [string]$SpeedProbe = "0"
) {
  $Fixture.Mode = $Mode
  $Fixture.Requests.Clear()
  $InstallDir = Join-Path $WorkDir "$Name-install"
  $Arguments = @{ InstallDir = $InstallDir }
  if ($Version) { $Arguments.Version = $Version }
  if (-not $InstallerPath) { $InstallerPath = $Installer }
  if ($SpeedProbe -eq "__unset") {
    Remove-Item Env:\PENGUIN_DOWNLOAD_SPEED_PROBE -ErrorAction SilentlyContinue
  } else {
    $env:PENGUIN_DOWNLOAD_SPEED_PROBE = $SpeedProbe
  }
  $Succeeded = $true
  $Output = @()
  try { $Output = @(& $InstallerPath @Arguments *>&1) } catch { $Succeeded = $false; $Output += $_ }
  Assert-True ($Succeeded -eq $ShouldSucceed) "$Name returned an unexpected result: $(($Output | Out-String).Trim())"
  Assert-True ($Fixture.Requests.Count -eq $ExpectedRequests) `
    "$Name made $($Fixture.Requests.Count) requests, expected $ExpectedRequests"
  [PSCustomObject]@{ InstallDir = $InstallDir; Requests = @($Fixture.Requests); Output = @($Output) }
}

function Invoke-ForwarderCase(
  [string]$Name,
  [string]$Mode,
  [string]$Source,
  [int]$ExpectedRequests,
  [string]$Version = "",
  [bool]$ShouldSucceed = $true,
  [string]$SpeedProbe = "0"
) {
  $Fixture.Mode = $Mode
  $Fixture.Requests.Clear()
  $InstallDir = Join-Path $WorkDir "$Name-install"
  if ($Version) {
    Remove-Item Env:\PENGUIN_ARCHIVE -ErrorAction SilentlyContinue
    $env:PENGUIN_VERSION = $Version
  } else {
    $env:PENGUIN_ARCHIVE = $Fixture.GoodBundle
    Remove-Item Env:\PENGUIN_VERSION -ErrorAction SilentlyContinue
  }
  $env:PENGUIN_INSTALL_DIR = $InstallDir
  $env:PENGUIN_DOWNLOAD_SOURCE = $Source
  if ($SpeedProbe -eq "__unset") {
    Remove-Item Env:\PENGUIN_DOWNLOAD_SPEED_PROBE -ErrorAction SilentlyContinue
  } else {
    $env:PENGUIN_DOWNLOAD_SPEED_PROBE = $SpeedProbe
  }
  Remove-Item Env:\PENGUIN_DOWNLOAD_BASE_URL, Env:\PENGUIN_DOWNLOAD_FALLBACK_BASE_URL -ErrorAction SilentlyContinue
  $Forwarder = Join-Path $RepoRoot "packages\landing\public\install.ps1"
  $Output = @()
  $Succeeded = $true
  try { $Output = @(& $Forwarder *>&1) } catch { $Succeeded = $false }
  Assert-True ($Succeeded -eq $ShouldSucceed) "$Name returned an unexpected result"
  Assert-True ($Fixture.Requests.Count -eq $ExpectedRequests) `
    "$Name made $($Fixture.Requests.Count) requests, expected $ExpectedRequests"
  Assert-True (-not (($Output | Out-String) -match 'aliyuncs\.com')) `
    "$Name exposed the OSS URL in normal output"
  [PSCustomObject]@{ InstallDir = $InstallDir; Requests = @($Fixture.Requests); Output = @($Output) }
}

try {
  New-Item -ItemType Directory -Path $WorkDir -Force | Out-Null
  # Keep the fixture tests away from the runner's user registry Path.
  $env:OS = "PenguinInstallerFixtureTest"
  Remove-Item Env:\PENGUIN_DOWNLOAD_BASE_URL, Env:\PENGUIN_DOWNLOAD_FALLBACK_BASE_URL, `
    Env:\PENGUIN_DOWNLOAD_SOURCE, Env:\PENGUIN_DOWNLOAD_SPEED_PROBE, Env:\PENGUIN_ARCHIVE, Env:\PENGUIN_INSTALL_DIR, `
    Env:\PENGUIN_VERSION -ErrorAction SilentlyContinue

  # --- Offline program archive: good install, then a failing upgrade must roll back. ---
  $InstallDir = Join-Path $WorkDir "offline-installed"
  $GoodArchive = New-FixtureArchive "valid"
  & $Installer -InstallDir $InstallDir -ArchivePath $GoodArchive *>&1 | Out-Null

  $FailedArchive = New-FixtureArchive "failure" $true
  $Failed = $false
  try {
    & $Installer -InstallDir $InstallDir -ArchivePath $FailedArchive *>&1 | Out-Null
  } catch {
    $Failed = $true
  }
  Assert-True $Failed "failing Windows upgrade unexpectedly succeeded"
  $Version = & (Join-Path $InstallDir "bin\penguin.cmd") --version
  Assert-True ($Version -eq "fixture-old") "previous Windows installation was not restored"
  Assert-True (Test-Path -LiteralPath (Join-Path $InstallDir "lib\dist\codemode\worker.js")) "codemode worker.js missing after Windows install rollback"
  Assert-True (Test-Path -LiteralPath (Join-Path $InstallDir "lib\dist\codemode\emscripten-module.wasm")) "codemode wasm missing after Windows install rollback"

  # --- A second installation beside the first leaves `penguin` with the first: with
  #     -NoModifyPath its bin directory is not put on the Path. ---
  $SecondDir = Join-Path $WorkDir "offline-second"
  $SecondBin = Join-Path $SecondDir "bin"
  & $Installer -InstallDir $SecondDir -ArchivePath $GoodArchive -NoModifyPath *>&1 | Out-Null
  $Version = & (Join-Path $SecondBin "penguin.cmd") --version
  Assert-True ($Version -eq "fixture-old") "second Windows installation did not produce a working command"
  Assert-True (($env:Path -split ";") -notcontains $SecondBin) "-NoModifyPath still put the second installation on the Path"

  # --- Every slow step names itself before it starts: an upgrade reports extracting, installing
  #     and removing the previous version, in that order. ---
  $UpgradeOutput = & $Installer -InstallDir $SecondDir -ArchivePath $GoodArchive -NoModifyPath *>&1 |
    Out-String -Width 4096
  $Steps = @($UpgradeOutput -split "\r?\n" | Where-Object { $_ -match ' \.\.\.$' } | Select-Object -Skip 1)
  Assert-True (($Steps -join "|") -eq "Extracting ...|Installing ...|Removing the previous version ...") `
    "a Windows upgrade did not report its steps in order: $($Steps -join ' | ')"

  # --- Canonical bundle fixtures: flat outer layer sealing payload.zip + checksum + installers. ---
  $BundleDir = Join-Path $WorkDir "bundle"
  New-Item -ItemType Directory -Path $BundleDir | Out-Null
  Copy-Item $GoodArchive (Join-Path $BundleDir "payload.zip")
  $PayloadHash = (Get-FileHash -LiteralPath (Join-Path $BundleDir "payload.zip") -Algorithm SHA256).Hash
  "$PayloadHash  payload.zip" |
    Set-Content -LiteralPath (Join-Path $BundleDir "payload.zip.sha256") -Encoding ascii
  Copy-Item (Join-Path $RepoRoot "install.ps1"), (Join-Path $RepoRoot "install.cmd") $BundleDir
  $Fixture.GoodBundle = Join-Path $WorkDir "penguin-win32-x64.zip"
  Compress-Archive -Path (Join-Path $BundleDir "*") -DestinationPath $Fixture.GoodBundle -CompressionLevel Fastest
  $GoodHash = (Get-FileHash $Fixture.GoodBundle -Algorithm SHA256).Hash
  "$GoodHash  penguin-win32-x64.zip" |
    Set-Content -LiteralPath "$($Fixture.GoodBundle).sha256" -Encoding ascii

  $BadBundleDir = Join-Path $WorkDir "bad-bundle"
  Copy-Item $BundleDir $BadBundleDir -Recurse
  (("0" * 64) + "  payload.zip") |
    Set-Content (Join-Path $BadBundleDir "payload.zip.sha256") -Encoding ascii
  $Fixture.BadInnerBundle = Join-Path $WorkDir "bad-inner.zip"
  Compress-Archive -Path (Join-Path $BadBundleDir "*") -DestinationPath $Fixture.BadInnerBundle
  $BadHash = (Get-FileHash $Fixture.BadInnerBundle -Algorithm SHA256).Hash
  "$BadHash  penguin-win32-x64.zip" |
    Set-Content -LiteralPath "$($Fixture.BadInnerBundle).sha256" -Encoding ascii

  $Fixture.LegacyArchive = $GoodArchive
  $Fixture.Probe64 = Join-Path $WorkDir "probe-64k.bin"
  $Fixture.Probe1M = Join-Path $WorkDir "probe-1m.bin"
  [IO.File]::WriteAllBytes($Fixture.Probe64, [byte[]]::new(65536))
  [IO.File]::WriteAllBytes($Fixture.Probe1M, [byte[]]::new(1048576))
  $Fixture.Probe64Hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Fixture.Probe64).Hash.ToLowerInvariant()
  $Fixture.Probe1MHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Fixture.Probe1M).Hash.ToLowerInvariant()

  # Model the release workflow's installer stamping without changing the source installer.
  $StampedInstaller = Join-Path $WorkDir "install-v0.0.0-test.ps1"
  $InstallerText = [IO.File]::ReadAllText($Installer, [Text.UTF8Encoding]::new($false))
  Assert-True ($InstallerText.Contains('__PENGUIN_RELEASE_VERSION__')) `
    "Windows installer release-version token is missing"
  $InstallerText = $InstallerText.Replace('__PENGUIN_RELEASE_VERSION__', 'v0.0.0-test')
  [IO.File]::WriteAllText($StampedInstaller, $InstallerText, [Text.UTF8Encoding]::new($false))

  # --- Local bundle via -ArchivePath: opened flat, sealed payload checksum verified. ---
  $BundleInstall = Join-Path $WorkDir "bundle-install"
  & $Installer -InstallDir $BundleInstall -ArchivePath $Fixture.GoodBundle *>&1 | Out-Null
  $Version = & (Join-Path $BundleInstall "bin\penguin.cmd") --version
  Assert-True ($Version -eq "fixture-old") "local bundle install did not produce a working command"

  # --- Extracted bundle: install.ps1 next to payload.zip installs it with no network. ---
  $SiblingDir = Join-Path $WorkDir "sibling"
  New-Item -ItemType Directory -Path $SiblingDir | Out-Null
  Expand-Archive -LiteralPath $Fixture.GoodBundle -DestinationPath $SiblingDir
  $SiblingInstall = Join-Path $WorkDir "sibling-install"
  $Fixture.Requests.Clear()
  & (Join-Path $SiblingDir "install.ps1") -InstallDir $SiblingInstall *>&1 | Out-Null
  Assert-True ($Fixture.Requests.Count -eq 0) "sibling install unexpectedly touched the network"
  $Version = & (Join-Path $SiblingInstall "bin\penguin.cmd") --version
  Assert-True ($Version -eq "fixture-old") "sibling install did not produce a working command"

  # --- Online cases. ---
  $canonical = Invoke-OnlineCase "canonical" "canonical" "" $true 3
  Assert-True ($canonical.Requests[0] -like "*/latest.json") `
    "unstamped installer did not resolve the OSS latest metadata"
  Assert-True ($canonical.Requests[1] -like "*/releases/v0.0.0-test/penguin-win32-x64.zip.sha256") `
    "unstamped installer did not lock the resolved OSS release"
  $Version = & (Join-Path $canonical.InstallDir "bin\penguin.cmd") --version
  Assert-True ($Version -eq "fixture-old") "canonical bundle was not installed"

  $stamped = Invoke-OnlineCase "stamped" "canonical" "" $true 2 $StampedInstaller
  # The published checksum comes first: it is what a kept download belongs to.
  Assert-True ($stamped.Requests[0] -eq "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.0.0-test/penguin-win32-x64.zip.sha256") `
    "stamped installer did not select its own immutable OSS release"
  Assert-True (-not (($stamped.Requests | Out-String) -match 'latest\.json')) `
    "stamped installer unexpectedly resolved latest metadata"

  $stampedFallback = Invoke-OnlineCase "stamped-fallback" "primary-network" "" $true 3 $StampedInstaller
  Assert-True ($stampedFallback.Requests[0] -like "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.0.0-test/*") `
    "stamped installer did not try its own OSS release first"
  Assert-True ($stampedFallback.Requests[1] -like "https://github.com/*/releases/download/v0.0.0-test/penguin-win32-x64.zip.sha256") `
    "stamped installer did not fall back to the same GitHub version"

  $speedProbeGitHubFast = Invoke-OnlineCase "speed-probe-github-fast" "speed-probe-github-fast" "" $true 6 $StampedInstaller "1"
  Assert-True (($speedProbeGitHubFast.Requests | Out-String) -match 'release-download-manifest\.tsv') `
    "speed probe did not request the release download manifest"
  Assert-True (($speedProbeGitHubFast.Requests | Out-String) -match 'probe-64k\.bin') `
    "speed probe did not request the small probe"
  Assert-True ($speedProbeGitHubFast.Requests[-1] -like "https://github.com/*/releases/download/v0.0.0-test/penguin-win32-x64.zip") `
    "speed probe did not select GitHub when it met the minimum speed"
  Assert-True (-not (($speedProbeGitHubFast.Requests | Out-String) -match 'aliyuncs\.com/[^\r\n]*probe-1m\.bin')) `
    "speed probe spent the paid mirror's bandwidth even though GitHub already met the minimum"

  $speedProbeDefaultOn = Invoke-OnlineCase "speed-probe-default-on" "speed-probe-github-fast" "" $true 6 $StampedInstaller "__unset"
  Assert-True ($speedProbeDefaultOn.Requests[-1] -like "https://github.com/*/releases/download/v0.0.0-test/penguin-win32-x64.zip") `
    "speed probe was not enabled by default"

  # Below the minimum the mirror is measured too, which is the seventh request of these two cases.
  $speedProbeOssFaster = Invoke-OnlineCase "speed-probe-oss-clearly-faster" "speed-probe-oss-clearly-faster" "" $true 7 $StampedInstaller "1"
  Assert-True (($speedProbeOssFaster.Requests | Out-String) -match 'aliyuncs\.com/[^\r\n]*probe-1m\.bin') `
    "speed probe did not measure the OSS mirror once GitHub was below the minimum speed"
  Assert-True ($speedProbeOssFaster.Requests[-1] -like "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/*/penguin-win32-x64.zip") `
    "speed probe did not switch to OSS when it was clearly faster than a slow GitHub"

  $speedProbeOssMarginal = Invoke-OnlineCase "speed-probe-oss-not-worth-switching" "speed-probe-oss-not-worth-switching" "" $true 7 $StampedInstaller "1"
  Assert-True ($speedProbeOssMarginal.Requests[-1] -like "https://github.com/*/releases/download/v0.0.0-test/penguin-win32-x64.zip") `
    "speed probe left GitHub even though OSS was not faster by the switch ratio"

  $speedProbeMissing = Invoke-OnlineCase "speed-probe-missing-manifest" "speed-probe-missing-manifest" "" $true 4 $StampedInstaller "1"
  Assert-True (($speedProbeMissing.Output | Out-String) -match 'Download source test was inconclusive') `
    "missing speed probe manifest did not fall back to the compatible source policy"

  $env:PENGUIN_DOWNLOAD_SOURCE = "github"
  $stampedGitHub = Invoke-OnlineCase "stamped-github" "canonical" "" $true 2 $StampedInstaller
  Assert-True ($stampedGitHub.Requests[0] -like "https://github.com/*/releases/download/v0.0.0-test/penguin-win32-x64.zip.sha256") `
    "stamped installer did not honor forced GitHub mode"
  Remove-Item Env:\PENGUIN_DOWNLOAD_SOURCE

  $env:PENGUIN_DOWNLOAD_BASE_URL = "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.0.0-test"
  $override = Invoke-OnlineCase "download-base-override" "canonical" "" $true 2
  Assert-True ($override.Requests[0] -eq "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.0.0-test/penguin-win32-x64.zip.sha256") `
    "download base override did not request the configured asset directory"
  Assert-True (($override.Output | Out-String) -match 'OSS mirror') `
    "download base override did not identify the OSS mirror"
  Assert-True (-not (($override.Output | Out-String) -match 'aliyuncs\.com')) `
    "download base override exposed the OSS URL in normal output"

  $env:PENGUIN_DOWNLOAD_FALLBACK_BASE_URL = "https://github.com/Prism-Shadow/penguin-harness/releases/download/v0.0.0-test"
  $fallback = Invoke-OnlineCase "download-fallback" "primary-network" "" $true 3
  Assert-True ($fallback.Requests[0] -like "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/*") `
    "download fallback did not try the primary source first"
  Assert-True ($fallback.Requests[1] -like "https://github.com/*/penguin-win32-x64.zip.sha256") `
    "download fallback did not use the same-version GitHub source"
  Assert-True (-not (($fallback.Output | Out-String) -match 'aliyuncs\.com')) `
    "download fallback exposed the OSS URL in normal output"
  Remove-Item Env:\PENGUIN_DOWNLOAD_FALLBACK_BASE_URL
  Remove-Item Env:\PENGUIN_DOWNLOAD_BASE_URL

  $env:PENGUIN_DOWNLOAD_FALLBACK_BASE_URL = "https://example.invalid/releases/v0.0.0-test"
  $fallbackWithoutBase = Invoke-OnlineCase "fallback-without-base" "primary-network" "" $true 3 $StampedInstaller
  Assert-True (-not (($fallbackWithoutBase.Requests | Out-String) -match 'example\.invalid')) `
    "fallback without base should not override auto/source fallback"
  Assert-True (($fallbackWithoutBase.Requests | Out-String) -match 'github\.com/.*/releases/download/v0\.0\.0-test/penguin-win32-x64\.zip') `
    "fallback without base did not keep the internal same-version GitHub fallback"
  Remove-Item Env:\PENGUIN_DOWNLOAD_FALLBACK_BASE_URL

  $forwarderOss = Invoke-ForwarderCase "forwarder-oss" "forwarder-oss" "auto" 2
  Assert-True ($forwarderOss.Requests[0] -like "*/latest.json") `
    "OSS forwarder did not request release metadata first"
  Assert-True ($forwarderOss.Requests[1] -like "*/releases/v0.0.0-test/install.ps1") `
    "OSS forwarder did not request the versioned installer"

  $forwarderGitHub = Invoke-ForwarderCase "forwarder-auto-github" "forwarder-auto-github" "auto" 2
  Assert-True ($forwarderGitHub.Requests[1] -like "https://github.com/*/releases/latest/download/install.ps1") `
    "forwarder did not fall back to the GitHub installer"

  $invalidMetadata = Invoke-ForwarderCase "forwarder-invalid-metadata" "forwarder-invalid-metadata" "auto" 2
  Assert-True ($invalidMetadata.Requests[1] -like "https://github.com/*/releases/latest/download/install.ps1") `
    "invalid OSS metadata did not fall back to the GitHub installer"

  $forcedGitHub = Invoke-ForwarderCase "forwarder-github" "canonical" "github" 1
  Assert-True ($forcedGitHub.Requests[0] -like "https://github.com/*/releases/latest/download/install.ps1") `
    "forced GitHub mode did not request the GitHub installer"

  $forcedOss = Invoke-ForwarderCase "forwarder-forced-oss-no-fallback" `
    "forced-oss-payload" "oss" 2 "v0.0.0-test" $false
  Assert-True (-not (($forcedOss.Requests | Out-String) -match 'github\.com')) `
    "forced OSS mode unexpectedly fell back to GitHub"

  $pinnedForwarder = Invoke-ForwarderCase "forwarder-pinned" "canonical" "auto" 3 "v0.0.0-test"
  Assert-True ($pinnedForwarder.Requests[0] -like "*/releases/v0.0.0-test/install.ps1") `
    "pinned forwarder did not request the versioned installer"
  Assert-True ($pinnedForwarder.Requests[1] -like "*/releases/v0.0.0-test/penguin-win32-x64.zip.sha256") `
    "pinned installer did not keep the selected release version"

  $speedProbeForwarder = Invoke-ForwarderCase "forwarder-speed-probe-handoff" "speed-probe-github-fast" "auto" 7 "v0.0.0-test" $true "1"
  Assert-True ($speedProbeForwarder.Requests[0] -like "*/releases/v0.0.0-test/install.ps1") `
    "speed probe handoff forwarder did not fetch the versioned installer"
  Assert-True ($speedProbeForwarder.Requests[-1] -like "https://github.com/*/releases/download/v0.0.0-test/penguin-win32-x64.zip") `
    "forwarder locked the payload source instead of letting the installer run speed probes"

  $speedProbeDefaultForwarder = Invoke-ForwarderCase "forwarder-speed-probe-default-handoff" "speed-probe-github-fast" "auto" 7 "v0.0.0-test" $true "__unset"
  Assert-True ($speedProbeDefaultForwarder.Requests[-1] -like "https://github.com/*/releases/download/v0.0.0-test/penguin-win32-x64.zip") `
    "forwarder handoff did not leave speed probing enabled by default"

  Remove-Item Env:\PENGUIN_ARCHIVE, Env:\PENGUIN_INSTALL_DIR, Env:\PENGUIN_DOWNLOAD_SOURCE, Env:\PENGUIN_DOWNLOAD_SPEED_PROBE, Env:\PENGUIN_VERSION -ErrorAction SilentlyContinue

  Invoke-OnlineCase "outer-mismatch" "outer-sha-mismatch" "" $false 3 | Out-Null
  Invoke-OnlineCase "inner-mismatch" "inner-sha-mismatch" "" $false 3 | Out-Null
  Invoke-OnlineCase "latest-404" "404" "" $false 2 | Out-Null
  Invoke-OnlineCase "pinned-network" "network" "v0.1.4" $false 2 | Out-Null
  $pinned = Invoke-OnlineCase "pinned-legacy" "legacy" "v0.1.4" $true 2
  Assert-True ($pinned.Requests[0] -like "*/releases/v0.1.4/penguin-win32-x64.zip.sha256") `
    "pinned legacy did not prefer the pinned OSS asset"


  # --- Interruptions: whatever stopped a run, running the installer again just works. ---
  function Invoke-StampedRun([string]$InstallDir, [string]$Mode, [string]$Source, [hashtable]$Extra = @{}) {
    $Fixture.Mode = $Mode
    $Fixture.Requests.Clear()
    $Fixture.Ranges.Clear()
    $env:PENGUIN_DOWNLOAD_SOURCE = $Source
    $env:PENGUIN_DOWNLOAD_SPEED_PROBE = "0"
    $Arguments = @{ InstallDir = $InstallDir } + $Extra
    $Succeeded = $true
    # Collected through the pipeline so what the installer printed before it threw (its finally
    # block included) survives the throw; an assignment would lose it. Errors are kept as their
    # message: an error record's display wraps long lines.
    $Output = [Collections.Generic.List[string]]::new()
    try {
      & $StampedInstaller @Arguments *>&1 | ForEach-Object {
        if ($_ -is [Management.Automation.ErrorRecord]) { $Output.Add($_.Exception.Message) } else { $Output.Add("$_") }
      }
    } catch {
      $Succeeded = $false
      $Output.Add($_.Exception.Message)
    }
    Remove-Item Env:\PENGUIN_DOWNLOAD_SOURCE, Env:\PENGUIN_DOWNLOAD_SPEED_PROBE -ErrorAction SilentlyContinue
    [PSCustomObject]@{
      Succeeded = $Succeeded
      Output = ($Output -join "`n")
      Requests = @($Fixture.Requests)
      Ranges = @($Fixture.Ranges)
    }
  }
  $BundleSize = (Get-Item -LiteralPath $Fixture.GoodBundle).Length
  $BundleHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Fixture.GoodBundle).Hash.ToLowerInvariant()

  # An interrupted download resumes on the next run, from the other source too: the part belongs
  # to the bundle's checksum, not to the host that served its first half.
  $ResumeDir = Join-Path $WorkDir "resume-install"
  $ResumePart = Join-Path $ResumeDir ".cache\download\penguin-win32-x64.zip.part"
  $cut = Invoke-StampedRun $ResumeDir "cut" "oss"
  Assert-True (-not $cut.Succeeded) "a download cut half way unexpectedly succeeded"
  Assert-True ((Get-Item -LiteralPath $ResumePart).Length -eq [Math]::Floor($BundleSize / 2)) `
    "an interrupted download did not keep its part"
  Assert-True ($cut.Output -match 're-running the installer resumes it') `
    "an interrupted download did not say that a re-run resumes it"
  $resumed = Invoke-StampedRun $ResumeDir "resumable" "github"
  Assert-True $resumed.Succeeded "the re-run after an interrupted download failed: $($resumed.Output)"
  Assert-True ($resumed.Output -match 'from GitHub \(resuming at ') "the re-run did not report resuming the download"
  Assert-True ($resumed.Ranges.Count -eq 1 -and $resumed.Ranges[0] -eq [Math]::Floor($BundleSize / 2)) `
    "the re-run did not resume from where the first run stopped"
  Assert-True (-not (Test-Path -LiteralPath (Join-Path $ResumeDir ".cache"))) "a resumed install kept its download"

  # A verified download survives a failure after it: the re-run installs it without downloading
  # again. The first run's extraction fails, and the run says which step failed.
  $ReuseDir = Join-Path $WorkDir "reuse-install"
  function global:Expand-Archive {
    param([string]$LiteralPath, [string]$DestinationPath, [switch]$Force)
    if ($DestinationPath -like "*.staging.*") { throw [IO.IOException]::new("fixture write failure") }
    Microsoft.PowerShell.Archive\Expand-Archive -LiteralPath $LiteralPath -DestinationPath $DestinationPath -Force:$Force
  }
  try {
    $reuseFirst = Invoke-StampedRun $ReuseDir "resumable" "auto"
  } finally {
    Remove-Item Function:\Expand-Archive -ErrorAction SilentlyContinue
  }
  Assert-True (-not $reuseFirst.Succeeded) "an install whose extraction failed unexpectedly succeeded"
  Assert-True ($reuseFirst.Output -match 'Extracting the program failed') "a failed extraction did not name the step"
  Assert-True ($reuseFirst.Output -match 'the verified download is kept, so it is not downloaded again') `
    "a failed extraction did not say what a re-run reuses"
  Assert-True (Test-Path -LiteralPath (Join-Path $ReuseDir ".cache\download\penguin-win32-x64.zip")) `
    "a failure after the download did not keep the verified archive"
  $reuseSecond = Invoke-StampedRun $ReuseDir "resumable" "auto"
  Assert-True $reuseSecond.Succeeded "the re-run with a verified download failed: $($reuseSecond.Output)"
  Assert-True ($reuseSecond.Output -match 'Using cached download penguin-win32-x64\.zip \.\.\.') `
    "the re-run did not say it used the cached download"
  Assert-True (@($reuseSecond.Requests | Where-Object { $_ -like "*/penguin-win32-x64.zip" }).Count -eq 0) `
    "the re-run downloaded a bundle it already had"

  # -KeepDownload keeps the verified archive after a successful install.
  $KeepDir = Join-Path $WorkDir "keep-install"
  $keep = Invoke-StampedRun $KeepDir "resumable" "auto" @{ KeepDownload = $true }
  Assert-True $keep.Succeeded "an install with -KeepDownload failed"
  Assert-True (Test-Path -LiteralPath (Join-Path $KeepDir ".cache\download\penguin-win32-x64.zip")) `
    "-KeepDownload did not keep the download"

  # A kept part that does not match its checksum is discarded and downloaded again from scratch.
  $CorruptPartDir = Join-Path $WorkDir "corrupt-part-install"
  $CorruptCache = Join-Path $CorruptPartDir ".cache\download"
  New-Item -ItemType Directory -Path $CorruptCache -Force | Out-Null
  [IO.File]::WriteAllBytes((Join-Path $CorruptCache "penguin-win32-x64.zip.part"), [byte[]]::new([Math]::Floor($BundleSize / 2)))
  Set-Content -LiteralPath (Join-Path $CorruptCache "penguin-win32-x64.zip.part.sha256") -Value $BundleHash -Encoding ascii
  $corruptPart = Invoke-StampedRun $CorruptPartDir "resumable" "auto"
  Assert-True $corruptPart.Succeeded "an install over a corrupt part failed: $($corruptPart.Output)"
  Assert-True ($corruptPart.Output -match 'did not match its checksum; downloading it again') `
    "a corrupt part was not reported and downloaded again"
  Assert-True (@($corruptPart.Requests | Where-Object { $_ -like "*/penguin-win32-x64.zip" }).Count -eq 2) `
    "a corrupt part was not resumed once and then downloaded from scratch"

  # A second install into a directory whose lock is held is refused before it touches anything.
  $LockDir = Join-Path $WorkDir "lock-install"
  New-Item -ItemType Directory -Path $LockDir | Out-Null
  $Held = [IO.File]::Open((Join-Path $LockDir ".installer.lock"), [IO.FileMode]::OpenOrCreate,
    [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
  try {
    $locked = Invoke-StampedRun $LockDir "canonical" "auto"
  } finally {
    $Held.Dispose()
  }
  Assert-True (-not $locked.Succeeded) "a second install ran while the lock was held"
  Assert-True ($locked.Output -match 'another PenguinHarness install into .* is running') `
    "the refused second install did not say why"
  Assert-True ($locked.Requests.Count -eq 0) "the refused second install downloaded anything"

  # A run killed mid-swap leaves the install half replaced: .old.<pid> holds the previous bin and
  # lib, the journal names the new bin that moved in, and lib is missing. The next run restores
  # the previous version first — so it works even when that run then fails — and removes the
  # working directories the killed run left.
  $SwapDir = Join-Path $WorkDir "swap-install"
  & $Installer -InstallDir $SwapDir -ArchivePath $GoodArchive -NoModifyPath *>&1 | Out-Null
  $KilledOld = Join-Path $SwapDir ".old.99999"
  New-Item -ItemType Directory -Path $KilledOld | Out-Null
  Move-Item -LiteralPath (Join-Path $SwapDir "bin") -Destination (Join-Path $KilledOld "bin")
  Move-Item -LiteralPath (Join-Path $SwapDir "lib") -Destination (Join-Path $KilledOld "lib")
  New-Item -ItemType Directory -Path (Join-Path $SwapDir "bin") | Out-Null
  @("@echo off", "echo half-new") | Set-Content -LiteralPath (Join-Path $SwapDir "bin\penguin.cmd") -Encoding ascii
  "bin" | Set-Content -LiteralPath (Join-Path $KilledOld ".swap-journal") -Encoding ascii
  New-Item -ItemType Directory -Path (Join-Path $SwapDir ".staging.99999\penguin") -Force | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $SwapDir ".install.killed") -Force | Out-Null
  $CorruptArchive = Join-Path $WorkDir "corrupt.zip"
  Copy-Item -LiteralPath $GoodArchive -Destination $CorruptArchive
  Copy-Item -LiteralPath "$GoodArchive.sha256" -Destination "$CorruptArchive.sha256"
  [IO.File]::AppendAllText($CorruptArchive, "corruption")
  $RecoverOutput = ""
  try {
    $RecoverOutput = & $Installer -InstallDir $SwapDir -ArchivePath $CorruptArchive -NoModifyPath *>&1 | Out-String -Width 4096
  } catch {
  }
  $Version = & (Join-Path $SwapDir "bin\penguin.cmd") --version
  Assert-True ($Version -eq "fixture-old") "the previous version was not restored after a mid-swap kill"
  Assert-True (Test-Path -LiteralPath (Join-Path $SwapDir "lib\fixture.txt")) "the restored install lost its lib directory"
  Assert-True (@(Get-ChildItem -LiteralPath $SwapDir -Force | Where-Object { $_.Name -match '^\.(install|old|staging)\.' }).Count -eq 0) `
    "recovery left working directories behind"

  Write-Host "Windows installer bundle, offline, rollback, online and interruption tests passed."
} finally {
  $env:Path = $OriginalPath
  $env:OS = $OriginalOs
  if ($null -eq $OriginalDownloadBaseUrl) {
    Remove-Item Env:\PENGUIN_DOWNLOAD_BASE_URL -ErrorAction SilentlyContinue
  } else {
    $env:PENGUIN_DOWNLOAD_BASE_URL = $OriginalDownloadBaseUrl
  }
  if ($null -eq $OriginalDownloadFallbackBaseUrl) {
    Remove-Item Env:\PENGUIN_DOWNLOAD_FALLBACK_BASE_URL -ErrorAction SilentlyContinue
  } else {
    $env:PENGUIN_DOWNLOAD_FALLBACK_BASE_URL = $OriginalDownloadFallbackBaseUrl
  }
  if ($null -eq $OriginalDownloadSource) {
    Remove-Item Env:\PENGUIN_DOWNLOAD_SOURCE -ErrorAction SilentlyContinue
  } else {
    $env:PENGUIN_DOWNLOAD_SOURCE = $OriginalDownloadSource
  }
  if ($null -eq $OriginalDownloadSpeedProbe) {
    Remove-Item Env:\PENGUIN_DOWNLOAD_SPEED_PROBE -ErrorAction SilentlyContinue
  } else {
    $env:PENGUIN_DOWNLOAD_SPEED_PROBE = $OriginalDownloadSpeedProbe
  }
  if ($null -eq $OriginalArchive) {
    Remove-Item Env:\PENGUIN_ARCHIVE -ErrorAction SilentlyContinue
  } else {
    $env:PENGUIN_ARCHIVE = $OriginalArchive
  }
  if ($null -eq $OriginalInstallDir) {
    Remove-Item Env:\PENGUIN_INSTALL_DIR -ErrorAction SilentlyContinue
  } else {
    $env:PENGUIN_INSTALL_DIR = $OriginalInstallDir
  }
  if ($null -eq $OriginalVersion) {
    Remove-Item Env:\PENGUIN_VERSION -ErrorAction SilentlyContinue
  } else {
    $env:PENGUIN_VERSION = $OriginalVersion
  }
  Remove-Item Function:\Invoke-WebRequest, Function:\Expand-Archive -ErrorAction SilentlyContinue
  Remove-Variable PenguinInstallerFixture -Scope Global -ErrorAction SilentlyContinue
  if (Test-Path -LiteralPath $WorkDir) { Remove-Item -LiteralPath $WorkDir -Recurse -Force }
}
