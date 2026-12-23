# PenguinHarness one-line installer for Windows.
#
#   irm https://penguin.ooo/install.ps1 | iex
#
# Options:
#   $env:PENGUIN_VERSION = "vX.Y.Z"     choose a version (same as -Version vX.Y.Z); a published Release
#                                         installer defaults to its own version, an unstamped source copy to latest
#   $env:PENGUIN_INSTALL_DIR = "<dir>"  install dir; default $env:USERPROFILE\.penguin
#   $env:PENGUIN_ARCHIVE = "<file>"     install a local Release zip without network access (same as -ArchivePath)
#   $env:PENGUIN_DOWNLOAD_SOURCE = "auto|oss|github" choose the online source; default auto
#                                         (speed-probed, with the same-version other source as fallback)
#   $env:PENGUIN_DOWNLOAD_SPEED_PROBE = "0" disable same-version OSS/GitHub probe timing in auto mode
#   $env:PENGUIN_DOWNLOAD_BASE_URL = "https://..." exact online asset directory selected by the stable forwarder
#   $env:PENGUIN_DOWNLOAD_FALLBACK_BASE_URL = "https://..." fallback for PENGUIN_DOWNLOAD_BASE_URL
#   -NoModifyPath                       do not add <install>\bin to the user Path; for a second installation
#                                       beside the one the `penguin` command belongs to
#   -KeepDownload                       keep the verified download in <install>\.cache\download after a
#                                       successful install (by default it is deleted once the install works)
#
# Each Release attaches exactly one Windows artifact: penguin-win32-x64.zip, a shallow installer
# bundle holding install.cmd, this script, the program payload (payload.zip) and the payload's
# checksum. Online installs download that bundle and verify it against its published .sha256;
# offline installs transfer the same single file, extract it once (the outer layer is flat, so
# no deep paths are created) and double-click install.cmd. Both paths verify the payload
# checksum sealed inside the bundle, then expand the payload straight into the short staging
# directory. Releases up to v0.1.5 shipped the program tree directly (top-level penguin\);
# such zips are still accepted, from -Version pins and -ArchivePath files alike.
#
# There is no -Universal on Windows: where the zip is unsuitable, install Node.js >= 24 and run
# `npm install -g @prismshadow/penguin-cli` instead.
#
# The data dir (%USERPROFILE%\.penguin\data) sits under the install home but is never touched by
# reinstall/upgrade (which only replace bin/lib/web/node/git). Upgrading = re-running this installer.
#
# Re-running after an interruption — Ctrl-C, a closed window, a killed process, a full disk — just
# works, the same way install.sh does it: a lock file keeps two installs into one directory apart;
# the run that holds it rolls back a swap an earlier run left half done and removes that run's
# working directories; the download is kept in <install>\.cache\download, tied to the checksum it
# was started against rather than to the host that served it, so it resumes from either source and
# a verified one is reused. It is deleted once the install works.
#
# Docs: https://penguin.ooo/docs/quickstart-cli
param(
  [string]$Version = "",
  [string]$InstallDir = "",
  [string]$ArchivePath = "",
  [switch]$NoModifyPath,
  [switch]$KeepDownload,
  [string]$Manifest = "",
  [string]$Registry = ""
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue" # Invoke-WebRequest progress rendering slows downloads massively on PS 5.1

$Repo = "https://github.com/Prism-Shadow/penguin-harness"
$OssOrigin = "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com"
$OssReleaseRoot = "$OssOrigin/releases"
$GitHubReleaseRoot = "$Repo/releases/download"
$GitHubLatestBase = "$Repo/releases/latest/download"
$Asset = "penguin-win32-x64.zip"
# Auto-mode source selection, one rule shared by install.ps1, install.sh and the download page on
# penguin.ooo (packages/landing/src/lib/download-source.ts):
#
#   1. Measure GitHub on the release's large probe file. At or above
#      $SpeedProbeGitHubMinBytesPerSecond it wins outright and OSS is never touched.
#   2. Only below that is OSS measured, and it takes over only when it is more than
#      $SpeedProbeOssSwitchRatio of GitHub — a mirror that is merely a little quicker does not
#      justify its bandwidth bill, and a slow GitHub download still resumes.
#
# GitHub is the free source, so every tie and every unmeasurable comparison stays there. The two
# constants are duplicated because these three implementations cannot import from each other — an
# installer is a standalone file fetched over the network. Change them in all three at once, which
# scripts/test-installer.sh pins.
#
# The total budget covers the whole probe: manifest, the small reachability pair, and up to two
# large probes. It is deliberately the sum of their caps, so the second large probe always gets its
# full window rather than being squeezed into declaring a healthy mirror unreachable.
$SpeedProbeManifestTimeoutSeconds = 5
$SpeedProbeSmallTimeoutSeconds = 5
$SpeedProbeLargeTimeoutSeconds = 8
$SpeedProbeTotalTimeoutSeconds = 26
$SpeedProbeGitHubMinBytesPerSecond = 262144
$SpeedProbeOssSwitchRatio = 1.5
$PayloadName = "payload.zip"
# The release workflow replaces this token with the immutable tag before publishing both the
# standalone installer and the copy sealed inside the Windows bundle.
$EmbeddedReleaseVersion = "__PENGUIN_RELEASE_VERSION__"

function Fail([string]$Message) {
  # `throw` rather than `exit`: the penguin.ooo forwarder runs this installer as an in-memory
  # script block (see packages/landing/public/install.ps1), where `exit` would terminate the
  # user's whole PowerShell session. `throw` aborts cleanly in both file and script-block runs.
  throw "error: $Message"
}

# Lists a zip's top-level entry names without extracting (PS 5.1-safe; Expand-Archive itself
# uses the same .NET type). Used to tell an installer bundle (contains payload.zip) from a
# program archive (payload.zip itself, or a pre-0.1.6 release zip with a top-level penguin\).
function Get-ZipEntryNames([string]$ZipPath) {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $Zip = [IO.Compression.ZipFile]::OpenRead($ZipPath)
  try {
    return @($Zip.Entries | ForEach-Object { $_.FullName })
  } finally {
    $Zip.Dispose()
  }
}

# The uncompressed size of everything in a zip, in bytes, read from its central directory.
function Get-ZipUncompressedBytes([string]$ZipPath, [string]$EntryName = "") {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $Zip = [IO.Compression.ZipFile]::OpenRead($ZipPath)
  try {
    $Total = 0L
    foreach ($Entry in $Zip.Entries) {
      if (-not $EntryName -or $Entry.FullName -eq $EntryName) { $Total += $Entry.Length }
    }
    return $Total
  } finally {
    $Zip.Dispose()
  }
}

# --- Free space, on the volume that holds the install directory: everything this installer
#     writes goes there (the download, the payload taken out of the bundle and the unpacked
#     program). An upgrade needs no room for the previous version, which is renamed aside. ---
# A program tree is about 2.6 times its compressed payload; the estimate is used only before the
# payload's own central directory can be read.
$ExtractRatio = 2.6

function Get-FreeBytes([string]$Path) {
  try {
    $Root = [IO.Path]::GetPathRoot([IO.Path]::GetFullPath($Path))
    if (-not $Root -or $Root.StartsWith("\\")) { return $null }
    return [Int64]([IO.DriveInfo]::new($Root)).AvailableFreeSpace
  } catch {
    return $null
  }
}

function Get-VolumeName([string]$Path) {
  try { return [IO.Path]::GetPathRoot([IO.Path]::GetFullPath($Path)) } catch { return "the volume" }
}

function ConvertTo-Mb([double]$Bytes) {
  return [Int64][Math]::Ceiling($Bytes / 1MB)
}

function Fail-DiskFull([double]$NeedBytes, [double]$FreeBytes, [string]$ResumeHint) {
  $Hint = if ($ResumeHint) { $ResumeHint } else { "this run downloaded nothing yet." }
  Fail "not enough disk space on $(Get-VolumeName $InstallDir) that holds ${InstallDir}: the install needs about $(ConvertTo-Mb $NeedBytes) MB free there, and $(ConvertTo-Mb $FreeBytes) MB is free. Free up space, then run the installer again; $Hint"
}

# Fails, with both figures, when the install volume has less than $NeedBytes free.
function Assert-FreeSpace([double]$NeedBytes, [string]$ResumeHint) {
  $Free = Get-FreeBytes $InstallDir
  if ($null -ne $Free -and $Free -lt $NeedBytes) { Fail-DiskFull $NeedBytes $Free $ResumeHint }
}

# What unpacking a bundle of $Bytes writes: the payload taken out of it (about its own size) plus
# the program tree, with 5 % headroom.
function Get-UnpackNeedBytes([double]$Bytes) {
  return ($Bytes + $Bytes * $ExtractRatio) * 1.05
}

# Whether a failure is the volume running out of room (ERROR_DISK_FULL / ERROR_HANDLE_DISK_FULL,
# or ENOSPC under pwsh elsewhere).
function Test-DiskFullError([object]$ErrorRecord) {
  $Exception = $ErrorRecord.Exception
  while ($Exception) {
    if ($Exception.HResult -in @(-2147024784, -2147024857)) { return $true }
    if ($Exception.Message -match 'not enough space on the disk|No space left on device') { return $true }
    $Exception = $Exception.InnerException
  }
  return $false
}

# Downloads $Uri into $OutFile, appending to what is already there. PowerShell 6.1+ has
# Invoke-WebRequest -Resume; Windows PowerShell 5.1 refuses a Range header on Invoke-WebRequest,
# so there the request is made directly (BITS would resume too, but it refuses to run in the
# non-interactive ssh session a machine install uses). A 416 means the file is already whole;
# a server that ignores the range answers 200 and the file is rewritten from the start. Either
# way the checksum check that follows decides.
function Invoke-RangeDownload([string]$Uri, [string]$OutFile) {
  $Offset = 0L
  if (Test-Path -LiteralPath $OutFile -PathType Leaf) { $Offset = (Get-Item -LiteralPath $OutFile).Length }
  $Request = [Net.HttpWebRequest]::Create($Uri)
  $Request.AllowAutoRedirect = $true
  if ($Offset -gt 0) { $Request.AddRange($Offset) }
  try {
    $Response = $Request.GetResponse()
  } catch [Net.WebException] {
    $Failed = $_.Exception.Response
    if ($Failed -and [int]$Failed.StatusCode -eq 416) {
      $Failed.Close()
      return
    }
    throw
  }
  try {
    $Mode = if ($Offset -gt 0 -and [int]$Response.StatusCode -eq 206) { [IO.FileMode]::Append } else { [IO.FileMode]::Create }
    $Out = [IO.File]::Open($OutFile, $Mode, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try {
      $Response.GetResponseStream().CopyTo($Out)
    } finally {
      $Out.Dispose()
    }
  } finally {
    $Response.Close()
  }
}

# Downloads into the part file: from the start, or continuing it.
function Invoke-PartDownload([string]$Uri, [string]$PartPath, [bool]$Resume) {
  if (-not $Resume) {
    Remove-Item -LiteralPath $PartPath -Force -ErrorAction SilentlyContinue
    Invoke-WebRequest -Uri $Uri -OutFile $PartPath -UseBasicParsing
  } elseif ((Get-Command Invoke-WebRequest).Parameters.ContainsKey("Resume")) {
    Invoke-WebRequest -Uri $Uri -OutFile $PartPath -UseBasicParsing -Resume
  } else {
    Invoke-RangeDownload $Uri $PartPath
  }
}

function Read-FirstToken([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return "" }
  $Text = Get-Content -LiteralPath $Path -Raw -ErrorAction SilentlyContinue
  if (-not $Text) { return "" }
  return (($Text.Trim() -split "\s+")[0]).ToLowerInvariant()
}

# Downloads the bundle's published checksum, then the bundle into the download cache; $null on a
# transport failure (the caller may try the same-version fallback). The checksum comes first
# because it is what a kept download belongs to: a verified archive with that checksum is reused
# as it is, and a part started against it resumes, whichever source served the first bytes — the
# OSS mirror carries the same bytes as GitHub. A part of another checksum is discarded.
function Get-ReleasePair(
  [string]$BaseUrl,
  [string]$ShaPath,
  [string]$CacheDir,
  [Int64]$AssetSize
) {
  $Label = Get-DownloadSourceLabel $BaseUrl
  $CachedZip = Join-Path $CacheDir $Asset
  $PartZip = "$CachedZip.part"
  Remove-Item -LiteralPath $ShaPath -Force -ErrorAction SilentlyContinue
  try {
    Invoke-WebRequest -Uri "$BaseUrl/$Asset.sha256" -OutFile $ShaPath -UseBasicParsing
  } catch {
    Remove-Item -LiteralPath $ShaPath -Force -ErrorAction SilentlyContinue
    return $null
  }
  $Hash = Read-FirstToken $ShaPath
  if (-not $Hash -or $Hash -notmatch '^[0-9a-f]+$') { Fail "checksum file is empty or malformed: $Asset.sha256" }
  New-Item -ItemType Directory -Path $CacheDir -Force | Out-Null
  if ((Test-Path -LiteralPath $CachedZip -PathType Leaf) -and (Read-FirstToken "$CachedZip.sha256") -eq $Hash) {
    Write-Host "Using cached download $Asset ..."
    return [PSCustomObject]@{ Hash = $Hash; File = $CachedZip; Reused = $true; Resumed = $false }
  }
  Remove-Item -LiteralPath $CachedZip, "$CachedZip.sha256" -Force -ErrorAction SilentlyContinue
  $Offset = 0L
  if ((Test-Path -LiteralPath $PartZip -PathType Leaf) -and (Read-FirstToken "$PartZip.sha256") -eq $Hash) {
    $Offset = (Get-Item -LiteralPath $PartZip).Length
  } else {
    Remove-Item -LiteralPath $PartZip, "$PartZip.sha256" -Force -ErrorAction SilentlyContinue
  }
  $ResumeHint = if ($Offset -gt 0) { "the part already downloaded is kept and resumes." } else { "" }
  # Fail before downloading when the whole install cannot fit: the rest of the download, the
  # payload taken out of it and the program tree. The size is the release manifest's.
  if ($AssetSize -gt 0) {
    Assert-FreeSpace ([Math]::Max([double]0, $AssetSize - $Offset) + (Get-UnpackNeedBytes $AssetSize)) $ResumeHint
  }
  Set-Content -LiteralPath "$PartZip.sha256" -Value $Hash -Encoding ascii
  $Resumed = $Offset -gt 0
  if ($Resumed) {
    Write-Host "Downloading $Asset from $Label (resuming at $(ConvertTo-Mb $Offset) MB) ..."
  } else {
    Write-Host "Downloading $Asset from $Label ..."
  }
  try {
    Invoke-PartDownload "$BaseUrl/$Asset" $PartZip $Resumed
  } catch {
    if (Test-DiskFullError $_) {
      $Done = if (Test-Path -LiteralPath $PartZip) { (Get-Item -LiteralPath $PartZip).Length } else { 0 }
      $Total = if ($AssetSize -gt 0) { $AssetSize } else { $Done }
      $Free = Get-FreeBytes $InstallDir
      Fail-DiskFull ([Math]::Max([double]0, $Total - $Done) + (Get-UnpackNeedBytes $Total)) $(if ($null -ne $Free) { $Free } else { 0 }) "the part already downloaded is kept and resumes."
    }
    return $null
  }
  return [PSCustomObject]@{ Hash = $Hash; File = $PartZip; Reused = $false; Resumed = $Resumed }
}

# --- A swap an earlier run started and never finished (the process was killed, or the machine
#     lost power). The swap moves the current dirs into .old.<pid>\ and then the new ones in,
#     writing each new directory's name to .old.<pid>\.swap-journal before it moves it, and marks
#     the backup .committed once the installed command has run from its final path. So:
#       - committed: the new version is complete and verified; the backup is only deleted;
#       - journal, not committed: roll back — remove what the journal names, move the backup in;
#       - no journal (an installer older than the journal): restore only the missing dirs.
#     Either way the previous version runs again, and the install that follows replaces it. ---
function Restore-InterruptedSwaps([string]$InstallDir, [string[]]$Dirs) {
  foreach ($Old in @(Get-ChildItem -LiteralPath $InstallDir -Directory -Force -Filter ".old.*" -ErrorAction SilentlyContinue)) {
    if (Test-Path -LiteralPath (Join-Path $Old.FullName ".committed")) {
      Remove-Item -LiteralPath $Old.FullName -Recurse -Force -ErrorAction SilentlyContinue
      continue
    }
    Write-Host "Restoring the installation an interrupted install left half replaced ..."
    $Journal = Join-Path $Old.FullName ".swap-journal"
    if (Test-Path -LiteralPath $Journal -PathType Leaf) {
      foreach ($d in @(Get-Content -LiteralPath $Journal)) {
        if ($Dirs -contains $d) {
          Remove-Item -LiteralPath (Join-Path $InstallDir $d) -Recurse -Force -ErrorAction SilentlyContinue
        }
      }
    }
    $Failed = $false
    foreach ($d in $Dirs) {
      $Saved = Join-Path $Old.FullName $d
      $Current = Join-Path $InstallDir $d
      if ((Test-Path -LiteralPath $Saved) -and -not (Test-Path -LiteralPath $Current)) {
        try { Move-Item -LiteralPath $Saved -Destination $Current -ErrorAction Stop } catch { $Failed = $true }
      }
    }
    # A backup that could not be put back stays for the install below to supersede.
    if (-not $Failed) { Remove-Item -LiteralPath $Old.FullName -Recurse -Force -ErrorAction SilentlyContinue }
  }
}

# Working directories a killed run left: this installer's own in the install directory (the
# lock is held, so no live run owns them), and an older installer's %TEMP%\penguin-install-<pid>
# when that process is gone, it holds nothing but what such a run writes, and nothing in it has
# changed for an hour.
function Remove-StaleInstallWork([string]$InstallDir) {
  $Said = $false
  $Stale = @(Get-ChildItem -LiteralPath $InstallDir -Directory -Force -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like ".install.*" -or $_.Name -like ".staging.*" })
  $TempRoot = [IO.Path]::GetTempPath()
  $Cutoff = [DateTime]::Now.AddHours(-1)
  foreach ($Dir in @(Get-ChildItem -LiteralPath $TempRoot -Directory -Filter "penguin-install-*" -ErrorAction SilentlyContinue)) {
    $OwnerPid = 0
    if (-not [int]::TryParse($Dir.Name.Substring("penguin-install-".Length), [ref]$OwnerPid)) { continue }
    if ($OwnerPid -eq $PID -or (Get-Process -Id $OwnerPid -ErrorAction SilentlyContinue)) { continue }
    $Entries = @(Get-ChildItem -LiteralPath $Dir.FullName -Force -ErrorAction SilentlyContinue)
    $Foreign = @($Entries | Where-Object {
      $_.Name -notin @($Asset, "$Asset.sha256", "latest.json", "release-download-manifest.tsv", "bundle") -and
      $_.Name -notlike "probe-*"
    })
    if ($Foreign.Count -gt 0) { continue }
    $Recent = @(Get-ChildItem -LiteralPath $Dir.FullName -Recurse -Force -ErrorAction SilentlyContinue |
      Where-Object { $_.LastWriteTime -gt $Cutoff })
    if ($Recent.Count -gt 0 -or $Dir.LastWriteTime -gt $Cutoff) { continue }
    $Stale += $Dir
  }
  foreach ($Dir in $Stale) {
    if (-not $Said) {
      Write-Host "Removing files left by an earlier interrupted install ..."
      $Said = $true
    }
    Remove-Item -LiteralPath $Dir.FullName -Recurse -Force -ErrorAction SilentlyContinue
  }
}

# Verifies a file against a sha256sum-format checksum file (`<hex>  <filename>`; the first
# token is the hash). Checksums are never optional: every install path either downloads the
# published .sha256 or reads the one sealed inside the bundle.
function Assert-Sha256([string]$FilePath, [string]$ShaPath, [string]$Label) {
  $Expected = ((Get-Content -LiteralPath $ShaPath -Raw).Trim() -split "\s+")[0]
  if (-not $Expected) { Fail "checksum file is empty or malformed: $ShaPath" }
  $Actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $FilePath).Hash
  if ($Actual -ine $Expected) { Fail "checksum mismatch for $([IO.Path]::GetFileName($FilePath))." }
  Write-Host "$Label checksum OK."
}

function Assert-HttpsUrl([string]$Name, [string]$Value) {
  try { $Uri = [Uri]$Value } catch { Fail "$Name is not a valid URL" }
  if (-not $Uri.IsAbsoluteUri -or $Uri.Scheme -ne "https") {
    Fail "$Name must be an absolute HTTPS URL"
  }
}

function Test-ReleaseTag([string]$Value) {
  return $Value -match '^v[0-9A-Za-z][0-9A-Za-z._-]*$'
}

function Try-DownloadFile([string]$Uri, [string]$OutFile, [int]$TimeoutSec) {
  try {
    Invoke-WebRequest -Uri $Uri -OutFile $OutFile -UseBasicParsing -TimeoutSec $TimeoutSec | Out-Null
    return $true
  } catch {
    Remove-Item -LiteralPath $OutFile -Force -ErrorAction SilentlyContinue
    return $false
  }
}

function Get-SpeedProbeTimeoutSec([DateTime]$Deadline, [int]$MaxSec) {
  $Remaining = [int][Math]::Ceiling(($Deadline - [DateTime]::UtcNow).TotalSeconds)
  if ($Remaining -le 0) { return 0 }
  return [Math]::Min($MaxSec, $Remaining)
}

function Get-OssLatestTag([string]$ManifestPath) {
  Remove-Item -LiteralPath $ManifestPath -Force -ErrorAction SilentlyContinue
  try {
    Invoke-WebRequest -Uri "$OssOrigin/latest.json" -OutFile $ManifestPath -UseBasicParsing -TimeoutSec 8 | Out-Null
  } catch {
    Remove-Item -LiteralPath $ManifestPath -Force -ErrorAction SilentlyContinue
    return ""
  }
  try {
    $Manifest = [IO.File]::ReadAllText($ManifestPath, [Text.UTF8Encoding]::new($false)) | ConvertFrom-Json
    $CandidateTag = [string]$Manifest.tag
    $CandidateBase = ([string]$Manifest.releaseBaseUrl).TrimEnd('/')
    if ([int]$Manifest.schemaVersion -eq 1 -and
        (Test-ReleaseTag $CandidateTag) -and
        $CandidateBase -eq "$OssReleaseRoot/$CandidateTag") {
      return $CandidateTag
    }
  } catch {
  }
  return ""
}

function Get-DownloadSourceLabel([string]$BaseUrl) {
  try { $HostName = ([Uri]$BaseUrl).Host } catch { return "configured mirror" }
  if ($HostName -like "*.aliyuncs.com") { return "OSS mirror" }
  if ($HostName -eq "github.com") { return "GitHub" }
  return "configured mirror"
}

function Test-SafeReleaseAssetName([string]$Value) {
  return $Value -match '^[A-Za-z0-9._+-]+$' -and -not $Value.Contains('..')
}

function Read-ReleaseDownloadManifest([string]$Tag, [string]$ManifestPath, [DateTime]$Deadline) {
  Remove-Item -LiteralPath $ManifestPath -Force -ErrorAction SilentlyContinue
  $TimeoutSec = Get-SpeedProbeTimeoutSec $Deadline $SpeedProbeManifestTimeoutSeconds
  if ($TimeoutSec -le 0 -or -not (Try-DownloadFile "$OssReleaseRoot/$Tag/release-download-manifest.tsv" $ManifestPath $TimeoutSec)) {
    $TimeoutSec = Get-SpeedProbeTimeoutSec $Deadline $SpeedProbeManifestTimeoutSeconds
    if ($TimeoutSec -le 0 -or -not (Try-DownloadFile "$GitHubReleaseRoot/$Tag/release-download-manifest.tsv" $ManifestPath $TimeoutSec)) {
      return $null
    }
  }

  $Lines = [IO.File]::ReadAllLines($ManifestPath, [Text.UTF8Encoding]::new($false))
  if ($Lines.Count -lt 4) { return $null }
  if ($Lines[0] -ne "penguin-release-download-manifest`t1`t$Tag") { return $null }

  $SmallProbe = $null
  $LargeProbe = $null
  $AssetSize = 0L
  foreach ($Line in $Lines | Select-Object -Skip 1) {
    if (-not $Line) { return $null }
    $Fields = $Line -split "`t"
    if ($Fields[0] -eq "probe") {
      if ($Fields.Count -ne 5) { return $null }
      $Probe = [PSCustomObject]@{
        Name = [string]$Fields[2]
        Size = 0L
        Sha256 = [string]$Fields[4]
      }
      if (-not (Test-SafeReleaseAssetName $Probe.Name)) { return $null }
      $ProbeSize = 0L
      if (-not [Int64]::TryParse([string]$Fields[3], [ref]$ProbeSize) -or $ProbeSize -le 0) { return $null }
      $Probe.Size = $ProbeSize
      if ($Probe.Sha256 -notmatch '^[0-9a-f]{64}$') { return $null }
      if ($Fields[1] -eq "small") { $SmallProbe = $Probe }
      if ($Fields[1] -eq "large") { $LargeProbe = $Probe }
    } elseif ($Fields[0] -eq "asset" -and $Fields.Count -eq 4 -and $Fields[1] -eq $Asset) {
      # Not part of the decision — an integrity check that this manifest belongs to a release which
      # actually carries this target's bundle, so a mismatched manifest cannot steer the probe.
      if (-not [Int64]::TryParse([string]$Fields[2], [ref]$AssetSize) -or $AssetSize -le 0) { return $null }
    }
  }

  if (-not $SmallProbe -or -not $LargeProbe -or $AssetSize -le 0) { return $null }
  [PSCustomObject]@{
    SmallProbe = $SmallProbe
    LargeProbe = $LargeProbe
    AssetSize = $AssetSize
  }
}

function Invoke-ProbeDownload(
  [string]$BaseUrl,
  [object]$Probe,
  [string]$Tmp,
  [string]$Label,
  [DateTime]$Deadline,
  [int]$MaxTimeoutSec = $SpeedProbeSmallTimeoutSeconds
) {
  $ProbePath = Join-Path $Tmp "probe-$Label-$($Probe.Name)"
  Remove-Item -LiteralPath $ProbePath -Force -ErrorAction SilentlyContinue
  $TimeoutSec = Get-SpeedProbeTimeoutSec $Deadline $MaxTimeoutSec
  if ($TimeoutSec -le 0) {
    return [PSCustomObject]@{ Ok = $false; Seconds = 0.0 }
  }
  $Succeeded = $false
  $Elapsed = Measure-Command {
    $Succeeded = Try-DownloadFile "$BaseUrl/$($Probe.Name)" $ProbePath $TimeoutSec
  }
  if (-not $Succeeded) {
    return [PSCustomObject]@{ Ok = $false; Seconds = 0.0 }
  }
  try {
    $Item = Get-Item -LiteralPath $ProbePath -ErrorAction Stop
    if ($Item.Length -ne $Probe.Size) {
      return [PSCustomObject]@{ Ok = $false; Seconds = 0.0 }
    }
    $ActualHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $ProbePath).Hash.ToLowerInvariant()
    if ($ActualHash -ne $Probe.Sha256) {
      return [PSCustomObject]@{ Ok = $false; Seconds = 0.0 }
    }
  } catch {
    return [PSCustomObject]@{ Ok = $false; Seconds = 0.0 }
  }
  $Seconds = [Math]::Max($Elapsed.TotalSeconds, 0.001)
  [PSCustomObject]@{ Ok = $true; Seconds = $Seconds }
}

# Throughput a completed probe measured, in bytes per second; 0 when it did not complete, which
# sorts it below any real measurement in the comparison below.
function Get-ProbeBytesPerSecond([object]$Probe, [Int64]$ProbeSize) {
  if (-not $Probe.Ok) { return 0.0 }
  return [double]$ProbeSize / [Math]::Max([double]$Probe.Seconds, 0.001)
}

# The shared rule, in one place: GitHub clears the minimum and wins outright, otherwise the mirror
# has to beat it by the switch ratio to take over.
function Select-SpeedProbeSource([double]$GitHubBytesPerSecond, [double]$OssBytesPerSecond) {
  if ($GitHubBytesPerSecond -ge $SpeedProbeGitHubMinBytesPerSecond) { return "github" }
  if ($OssBytesPerSecond -gt ($GitHubBytesPerSecond * $SpeedProbeOssSwitchRatio)) { return "oss" }
  return "github"
}

function Select-SpeedProbeDownloadSources([string]$Tag, [string]$Tmp) {
  $Deadline = [DateTime]::UtcNow.AddSeconds($SpeedProbeTotalTimeoutSeconds)
  $Manifest = Read-ReleaseDownloadManifest $Tag (Join-Path $Tmp "release-download-manifest.tsv") $Deadline
  if (-not $Manifest) { return $null }

  Write-Host "Testing OSS mirror and GitHub download sources ..."
  $OssBase = "$OssReleaseRoot/$Tag"
  $GitHubBase = "$GitHubReleaseRoot/$Tag"
  $OssSmall = Invoke-ProbeDownload $OssBase $Manifest.SmallProbe $Tmp "oss-small" $Deadline
  $GitHubSmall = Invoke-ProbeDownload $GitHubBase $Manifest.SmallProbe $Tmp "github-small" $Deadline

  if ($GitHubSmall.Ok -and -not $OssSmall.Ok) {
    Write-Host "Selected GitHub (OSS mirror probe unavailable)."
    return [PSCustomObject]@{ BaseUrl = $GitHubBase; FallbackBaseUrl = $OssBase; AssetSize = $Manifest.AssetSize }
  }
  if ($OssSmall.Ok -and -not $GitHubSmall.Ok) {
    Write-Host "Selected OSS mirror (GitHub probe unavailable)."
    return [PSCustomObject]@{ BaseUrl = $OssBase; FallbackBaseUrl = $GitHubBase; AssetSize = $Manifest.AssetSize }
  }
  if (-not $OssSmall.Ok -and -not $GitHubSmall.Ok) { return $null }

  $GitHubLarge = Invoke-ProbeDownload $GitHubBase $Manifest.LargeProbe $Tmp "github-large" $Deadline $SpeedProbeLargeTimeoutSeconds
  $GitHubBytesPerSecond = Get-ProbeBytesPerSecond $GitHubLarge $Manifest.LargeProbe.Size

  # OSS is measured only once GitHub has failed the minimum: above it GitHub has already won, and
  # the mirror's bandwidth is not spent on a probe that could not change the answer. Probing runs
  # one source at a time on purpose — two concurrent transfers share the link and would each read
  # as half as fast, which an absolute threshold cannot tolerate.
  $OssBytesPerSecond = 0.0
  if ($GitHubBytesPerSecond -lt $SpeedProbeGitHubMinBytesPerSecond) {
    $OssLarge = Invoke-ProbeDownload $OssBase $Manifest.LargeProbe $Tmp "oss-large" $Deadline $SpeedProbeLargeTimeoutSeconds
    $OssBytesPerSecond = Get-ProbeBytesPerSecond $OssLarge $Manifest.LargeProbe.Size
  }

  if ((Select-SpeedProbeSource $GitHubBytesPerSecond $OssBytesPerSecond) -eq "github") {
    if ($GitHubBytesPerSecond -ge $SpeedProbeGitHubMinBytesPerSecond) {
      Write-Host "Selected GitHub (meets minimum download speed)."
    } else {
      Write-Host "Selected GitHub (the OSS mirror was not enough faster to be worth switching)."
    }
    return [PSCustomObject]@{ BaseUrl = $GitHubBase; FallbackBaseUrl = $OssBase; AssetSize = $Manifest.AssetSize }
  }
  Write-Host "Selected OSS mirror (clearly faster than GitHub here)."
  return [PSCustomObject]@{ BaseUrl = $OssBase; FallbackBaseUrl = $GitHubBase; AssetSize = $Manifest.AssetSize }
}

function Restore-PreviousInstall(
  [string]$InstallDir,
  [string]$OldDir,
  [string[]]$MovedOld,
  [string[]]$MovedNew
) {
  foreach ($d in @($MovedNew)) {
    if (-not $d) { continue }
    $Current = Join-Path $InstallDir $d
    if (Test-Path -LiteralPath $Current) {
      Remove-Item -LiteralPath $Current -Recurse -Force -ErrorAction Stop
    }
  }
  foreach ($d in @($MovedOld)) {
    if (-not $d) { continue }
    $Previous = Join-Path $OldDir $d
    if (Test-Path -LiteralPath $Previous) {
      Move-Item -LiteralPath $Previous -Destination (Join-Path $InstallDir $d) -ErrorAction Stop
    }
  }
}

# --- Reject explicit pinned manifest/registry requests until Windows runtime artifacts exist ---
$ExplicitPinnedArg = $PSBoundParameters.ContainsKey("Manifest") -or
  $PSBoundParameters.ContainsKey("Registry") -or
  @(@($Version, $InstallDir, $ArchivePath) + @($args) | Where-Object {
    $_ -is [string] -and $_ -match '^--?(manifest|registry)(=|$)'
  }).Count -gt 0
$ExplicitPinnedEnv = ($null -ne [Environment]::GetEnvironmentVariable("PENGUIN_MANIFEST")) -or
  ($null -ne [Environment]::GetEnvironmentVariable("PENGUIN_REGISTRY"))
if ($ExplicitPinnedArg -or $ExplicitPinnedEnv) {
  Fail "pinned manifest/registry installs are not supported on Windows yet; omit -Manifest/-Registry and PENGUIN_MANIFEST/PENGUIN_REGISTRY to run the standard Windows installer."
}
if (@($args).Count -gt 0) {
  Fail "unknown option or unexpected argument: $($args[0])"
}

# --- Resolve options (parameters win over env vars, mirroring install.sh's --version) ---
if (-not $Version) { $Version = if ($env:PENGUIN_VERSION) { $env:PENGUIN_VERSION } else { "" } }
if (-not $InstallDir) {
  $InstallDir = if ($env:PENGUIN_INSTALL_DIR) { $env:PENGUIN_INSTALL_DIR } else { Join-Path $env:USERPROFILE ".penguin" }
}
if (-not $ArchivePath) {
  $ArchivePath = if ($env:PENGUIN_ARCHIVE) { $env:PENGUIN_ARCHIVE } else { "" }
}
$DownloadBaseUrl = if ($env:PENGUIN_DOWNLOAD_BASE_URL) {
  $env:PENGUIN_DOWNLOAD_BASE_URL.TrimEnd('/')
} else {
  ""
}
$DownloadFallbackBaseUrl = if ($env:PENGUIN_DOWNLOAD_FALLBACK_BASE_URL) {
  $env:PENGUIN_DOWNLOAD_FALLBACK_BASE_URL.TrimEnd('/')
} else {
  ""
}
if (-not $DownloadBaseUrl) { $DownloadFallbackBaseUrl = "" }
$SourceMode = if ($env:PENGUIN_DOWNLOAD_SOURCE) {
  $env:PENGUIN_DOWNLOAD_SOURCE.ToLowerInvariant()
} else {
  "auto"
}
$DownloadSpeedProbe = if ($env:PENGUIN_DOWNLOAD_SPEED_PROBE) {
  $env:PENGUIN_DOWNLOAD_SPEED_PROBE
} else {
  "1"
}
# An extracted installer bundle keeps install.cmd, this script, payload.zip and its checksum
# together. `$PSScriptRoot` is empty for the documented `irm ... | iex` path, so online installs
# do not accidentally pick up an unrelated archive from the caller's current directory.
if (-not $ArchivePath -and $PSScriptRoot) {
  $SiblingArchive = Join-Path $PSScriptRoot $PayloadName
  if (Test-Path -LiteralPath $SiblingArchive -PathType Leaf) { $ArchivePath = $SiblingArchive }
}
if ($ArchivePath -and $Version) {
  Fail "-ArchivePath/PENGUIN_ARCHIVE cannot be combined with -Version/PENGUIN_VERSION"
}
if ($Version -and -not (Test-ReleaseTag $Version)) {
  Fail "invalid release version: $Version"
}
if ($SourceMode -notin @("auto", "oss", "github")) {
  Fail "PENGUIN_DOWNLOAD_SOURCE must be auto, oss, or github"
}
if ($DownloadSpeedProbe -notin @("0", "1")) {
  Fail "PENGUIN_DOWNLOAD_SPEED_PROBE must be 0 or 1"
}
$ResolvedReleaseVersion = if ($Version) {
  $Version
} elseif (Test-ReleaseTag $EmbeddedReleaseVersion) {
  $EmbeddedReleaseVersion
} else {
  ""
}
if ($DownloadBaseUrl) {
  Assert-HttpsUrl "PENGUIN_DOWNLOAD_BASE_URL" $DownloadBaseUrl
}
if ($DownloadBaseUrl -and $DownloadFallbackBaseUrl) {
  Assert-HttpsUrl "PENGUIN_DOWNLOAD_FALLBACK_BASE_URL" $DownloadFallbackBaseUrl
}

# --- Platform preconditions: 64-bit Windows; the only Windows package is x64 (ARM64 runs it emulated) ---
if (-not [Environment]::Is64BitOperatingSystem) {
  Fail "32-bit Windows is not supported. Install Node.js >= 24 and use: npm install -g @prismshadow/penguin-cli"
}
if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") {
  Write-Host "note: no native ARM64 package yet; installing the x64 package (runs via emulation)."
}

# PowerShell 5.1 defaults to TLS 1.0 on older systems; GitHub requires TLS 1.2+.
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {
  # .NET builds where the enum is immutable already default to TLS 1.2+.
}

# --- Install directory, lock, leftovers. The working directory lives inside the install directory,
#     on the same volume as the final directories, and is made only once the install lock is held,
#     so the sweep of stale working directories can never remove a live one. The lock is a file
#     opened with no sharing: Windows releases it however the process ends, a kill included. ---
$Dirs = @("bin", "lib", "web", "node", "git")
$CreatedInstallDir = -not (Test-Path -LiteralPath $InstallDir)
New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
$CacheDir = Join-Path $InstallDir ".cache\download"
$CachedZip = Join-Path $CacheDir $Asset
$PartZip = "$CachedZip.part"
# Pre-declare so the finally block can read them even when an early failure skipped the
# assignments (the user's session may run this under Set-StrictMode via the forwarder).
$Tmp = $null
$Staging = $null
$OldDir = $null
$InstallLock = $null
$InstallSucceeded = $false
$UsingLocalArchive = [bool]$ArchivePath
# What a failure can promise about running the installer again.
$ResumeHint = if ($UsingLocalArchive) { "it reads the same archive again." } else { "" }

try {
  try {
    $InstallLock = [IO.File]::Open((Join-Path $InstallDir ".installer.lock"), [IO.FileMode]::OpenOrCreate,
      [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
  } catch {
    # A sharing violation is another install holding the file; .NET method errors arrive wrapped.
    $LockError = if ($_.Exception.InnerException) { $_.Exception.InnerException } else { $_.Exception }
    if ($LockError -is [IO.IOException]) {
      Fail "another PenguinHarness install into $InstallDir is running. Let it finish; run this installer again only if that one fails."
    }
    Fail "cannot create the install lock in ${InstallDir}: $($LockError.Message)"
  }
  Restore-InterruptedSwaps $InstallDir $Dirs
  Remove-StaleInstallWork $InstallDir
  $Tmp = Join-Path $InstallDir (".install." + [IO.Path]::GetRandomFileName().Replace(".", ""))
  New-Item -ItemType Directory -Path $Tmp | Out-Null

  if ($UsingLocalArchive) {
    try {
      $ZipPath = (Resolve-Path -LiteralPath $ArchivePath -ErrorAction Stop).Path
    } catch {
      Fail "local archive not found: $ArchivePath"
    }
    $ArchiveName = [IO.Path]::GetFileName($ZipPath)
    Write-Host "Using local archive $ZipPath ..."
  } else {
    # --- Download. Explicit forwarder/configured URLs win. Otherwise a stamped Release installer
    #     uses its own immutable version: auto prefers OSS and falls back only to the same GitHub
    #     tag. An unstamped source-tree installer resolves latest.json first so it also locks one
    #     version before downloading assets. ---
    $BaseUrl = ""
    $FallbackBaseUrl = $DownloadFallbackBaseUrl
    $AssetSize = 0L
    if ($DownloadBaseUrl) {
      $BaseUrl = $DownloadBaseUrl
    } elseif ($SourceMode -eq "github") {
      $BaseUrl = if ($ResolvedReleaseVersion) {
        "$GitHubReleaseRoot/$ResolvedReleaseVersion"
      } else {
        $GitHubLatestBase
      }
    } else {
      $SelectedTag = $ResolvedReleaseVersion
      if (-not $SelectedTag) {
        $SelectedTag = Get-OssLatestTag (Join-Path $Tmp "latest.json")
      }
      if ($SelectedTag) {
        $BaseUrl = "$OssReleaseRoot/$SelectedTag"
        if ($SourceMode -eq "auto" -and -not $FallbackBaseUrl) {
          $FallbackBaseUrl = "$GitHubReleaseRoot/$SelectedTag"
        }
        if ($SourceMode -eq "auto" -and $DownloadSpeedProbe -eq "1" -and -not $DownloadBaseUrl) {
          $SpeedProbeSources = Select-SpeedProbeDownloadSources $SelectedTag $Tmp
          if ($SpeedProbeSources) {
            $BaseUrl = $SpeedProbeSources.BaseUrl
            $FallbackBaseUrl = $SpeedProbeSources.FallbackBaseUrl
            $AssetSize = [Int64]$SpeedProbeSources.AssetSize
          } else {
            Write-Host "Download source test was inconclusive; using OSS with same-version GitHub fallback."
          }
        }
      } elseif ($SourceMode -eq "oss") {
        Fail "the OSS mirror is unavailable or its release metadata is invalid."
      } else {
        $BaseUrl = $GitHubLatestBase
      }
    }

    # Online: the canonical bundle, verified against its published checksum, kept in the cache
    # until the install has worked. A kept file that turns out not to match — a part whose tail a
    # power loss garbled, a cached archive damaged on disk — is discarded and downloaded once
    # more from scratch; a fresh download that does not match aborts.
    $ArchiveName = $Asset
    $ShaPath = Join-Path $Tmp "$Asset.sha256"
    $Round = 1
    while ($true) {
      $Pair = Get-ReleasePair $BaseUrl $ShaPath $CacheDir $AssetSize
      if (-not $Pair) {
        if ($FallbackBaseUrl -and $FallbackBaseUrl -ne $BaseUrl) {
          Write-Host "Primary download source unavailable; trying $(Get-DownloadSourceLabel $FallbackBaseUrl) ..."
          $Pair = Get-ReleasePair $FallbackBaseUrl $ShaPath $CacheDir $AssetSize
          if (-not $Pair) {
            Fail "download failed from both the primary source and its fallback. Check your network, then retry."
          }
        } else {
          Fail "download failed from $(Get-DownloadSourceLabel $BaseUrl). Check the version tag and your network, then retry."
        }
      }
      $Actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $Pair.File).Hash.ToLowerInvariant()
      if ($Actual -eq $Pair.Hash) {
        Write-Host "Bundle checksum OK."
        if (-not $Pair.Reused) {
          # Only a verified file takes the final name, so a later run can trust it by its sidecar.
          Move-Item -LiteralPath "$PartZip.sha256" -Destination "$CachedZip.sha256" -Force
          Move-Item -LiteralPath $PartZip -Destination $CachedZip -Force
        }
        break
      }
      Remove-Item -LiteralPath $Pair.File, "$($Pair.File).sha256" -Force -ErrorAction SilentlyContinue
      if ($Round -eq 1 -and ($Pair.Reused -or $Pair.Resumed)) {
        Write-Host "The kept download did not match its checksum; downloading it again ..."
        $Round = 2
        continue
      }
      Fail "checksum mismatch for $Asset."
    }
    $ZipPath = $CachedZip
    $ResumeHint = "the verified download is kept, so it is not downloaded again."
  }

  # --- Resolve the program payload. An installer bundle (contains payload.zip) is opened flat
  #     and its sealed payload checksum verified; a program archive (payload.zip itself, or a
  #     pre-0.1.6 release zip with a top-level penguin\) is used directly. ---
  $ArchiveShape = if ((Get-ZipEntryNames $ZipPath) -contains $PayloadName) { "bundle" } else { "program" }
  if ($ArchiveShape -eq "bundle") {
    # A local bundle is self-verifying through its sealed payload checksum; when the published
    # outer .sha256 was transferred alongside it, verify that layer too.
    if ($UsingLocalArchive -and (Test-Path -LiteralPath "$ZipPath.sha256" -PathType Leaf)) {
      Assert-Sha256 $ZipPath "$ZipPath.sha256" "Bundle"
    }
    # Room for the payload taken out of the bundle and the program unpacked from it.
    $BundleNeed = Get-UnpackNeedBytes (Get-ZipUncompressedBytes $ZipPath $PayloadName)
    Assert-FreeSpace $BundleNeed $ResumeHint
    $BundleDir = Join-Path $Tmp "bundle"
    New-Item -ItemType Directory -Path $BundleDir | Out-Null
    Write-Host "Opening installer bundle ..."
    try {
      # The outer layer is flat (four files), so this extraction never creates deep paths.
      Expand-Archive -LiteralPath $ZipPath -DestinationPath $BundleDir -Force
    } catch {
      Remove-Item -LiteralPath $BundleDir -Recurse -Force -ErrorAction SilentlyContinue
      $Free = Get-FreeBytes $InstallDir
      if ((Test-DiskFullError $_) -or ($null -ne $Free -and $Free -lt $BundleNeed)) {
        Fail-DiskFull $BundleNeed $(if ($null -ne $Free) { $Free } else { 0 }) $ResumeHint
      }
      Fail "Opening the installer bundle failed: $($_.Exception.Message) Run the installer again; $ResumeHint"
    }
    $ZipPath = Join-Path $BundleDir $PayloadName
    if (-not (Test-Path -LiteralPath $ZipPath -PathType Leaf)) {
      Fail "unexpected bundle layout: $PayloadName missing."
    }
    if (-not (Test-Path -LiteralPath "$ZipPath.sha256" -PathType Leaf)) {
      Fail "unexpected bundle layout: $PayloadName.sha256 missing."
    }
    try {
      Assert-Sha256 $ZipPath "$ZipPath.sha256" "Payload"
    } catch {
      # A downloaded bundle whose sealed payload does not verify is of no use to a re-run.
      if (-not $UsingLocalArchive) {
        Remove-Item -LiteralPath $CachedZip, "$CachedZip.sha256" -Force -ErrorAction SilentlyContinue
      }
      throw
    }
  } elseif ($UsingLocalArchive) {
    # Program archive from disk: an adjacent checksum is required — its own, or the canonical
    # asset checksum next to a renamed legacy file. (An online download was already verified
    # against the published .sha256 above.)
    $ShaPath = "$ZipPath.sha256"
    if (-not (Test-Path -LiteralPath $ShaPath -PathType Leaf) -and
        $ArchiveName -ine $Asset) {
      $CanonicalShaPath = Join-Path ([IO.Path]::GetDirectoryName($ZipPath)) "$Asset.sha256"
      if (Test-Path -LiteralPath $CanonicalShaPath -PathType Leaf) {
        $ShaPath = $CanonicalShaPath
      }
    }
    if (-not (Test-Path -LiteralPath $ShaPath -PathType Leaf)) {
      Fail "offline checksum file not found: $ShaPath"
    }
    Assert-Sha256 $ZipPath $ShaPath "Payload"
  }

  # --- Extract into staging, then swap by same-volume renames. Keep the previous dirs in .old.$PID
  #    until the installed command runs successfully; any move or launch failure restores them.
  #    The data dir (%USERPROFILE%\.penguin\data) is never part of the swap. ---
  $Staging = Join-Path $InstallDir ".staging.$PID"
  $OldDir = Join-Path $InstallDir ".old.$PID"
  if (Test-Path $Staging) { Remove-Item -Recurse -Force $Staging }
  if (Test-Path $OldDir) { Remove-Item -Recurse -Force $OldDir }
  New-Item -ItemType Directory -Path $Staging | Out-Null

  # Room for the program tree, from the payload's own central directory plus 10 % for per-file
  # allocation overhead.
  $TreeNeed = (Get-ZipUncompressedBytes $ZipPath) * 1.1
  Assert-FreeSpace $TreeNeed $ResumeHint
  Write-Host "Extracting ..."
  try {
    Expand-Archive -LiteralPath $ZipPath -DestinationPath $Staging -Force
  } catch {
    Remove-Item -LiteralPath $Staging -Recurse -Force -ErrorAction SilentlyContinue
    $Free = Get-FreeBytes $InstallDir
    if ((Test-DiskFullError $_) -or ($null -ne $Free -and $Free -lt $TreeNeed)) {
      Fail-DiskFull $TreeNeed $(if ($null -ne $Free) { $Free } else { 0 }) $ResumeHint
    }
    Fail "Extracting the program failed: $($_.Exception.Message) Run the installer again; $ResumeHint"
  }
  $NewRoot = Join-Path $Staging "penguin"
  if (-not (Test-Path $NewRoot)) { Fail "unexpected archive layout: top-level penguin\ missing." }
  if (-not (Test-Path (Join-Path $NewRoot "bin"))) { Fail "unexpected archive layout: penguin\bin missing." }
  $ManifestPath = Join-Path $NewRoot "package-manifest.json"
  if (Test-Path -LiteralPath $ManifestPath -PathType Leaf) {
    try {
      $PackageManifest = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json
    } catch {
      Fail "package manifest is malformed: $($_.Exception.Message)"
    }
    $TargetProperty = $PackageManifest.PSObject.Properties["target"]
    if ($null -eq $TargetProperty -or -not $TargetProperty.Value) {
      Fail "package manifest is malformed: target missing."
    }
    if ([string]$TargetProperty.Value -ine "win32-x64") {
      Fail "package target mismatch: expected win32-x64, found $($TargetProperty.Value)."
    }
  } elseif ($UsingLocalArchive -and $ArchiveShape -eq "program" -and
            $ArchiveName -ine $Asset -and $ArchiveName -ine $PayloadName) {
    Fail "a renamed local archive must contain package-manifest.json; use the original filename for legacy packages."
  }

  $MovedOld = @()
  $MovedNew = @()
  New-Item -ItemType Directory -Path $OldDir | Out-Null
  # The journal names each new directory before it moves in, so a run killed mid-swap can be
  # rolled back exactly by the next one (Restore-InterruptedSwaps).
  $SwapJournal = Join-Path $OldDir ".swap-journal"
  [IO.File]::WriteAllText($SwapJournal, "")
  Write-Host "Installing ..."
  try {
    foreach ($d in $Dirs) {
      $Existing = Join-Path $InstallDir $d
      if (Test-Path -LiteralPath $Existing) {
        Move-Item -LiteralPath $Existing -Destination (Join-Path $OldDir $d)
        $MovedOld += $d
      }
    }
    foreach ($d in $Dirs) {
      $Src = Join-Path $NewRoot $d
      if (Test-Path -LiteralPath $Src) {
        Add-Content -LiteralPath $SwapJournal -Value $d -Encoding ascii
        Move-Item -LiteralPath $Src -Destination (Join-Path $InstallDir $d)
        $MovedNew += $d
      }
    }

    # --- Launcher shim: shipped in the payload; (re)generated only when missing. There is
    #     deliberately no penguin.ps1 launcher — PowerShell would prefer it over penguin.cmd on
    #     PATH, and client Windows defaults to the Restricted execution policy, so a .ps1
    #     launcher makes the plain `penguin` command fail with "running scripts is disabled".
    #     Batch files are policy-exempt and both PowerShell and cmd.exe resolve penguin.cmd.
    #     (bin\ is swapped wholesale above, so upgrading also removes the penguin.ps1 that
    #     pre-0.1.6 payloads shipped.) ---
    $CmdShim = Join-Path $InstallDir "bin\penguin.cmd"
    if (-not (Test-Path -LiteralPath $CmdShim)) {
      @(
        '@echo off'
        'setlocal'
        'set "DIR=%~dp0.."'
        'if not defined PENGUIN_WEB_DIST set "PENGUIN_WEB_DIST=%DIR%\web"'
        'if exist "%DIR%\git\usr\bin\sh.exe" set "PENGUIN_BUNDLED_SHELL=%DIR%\git\usr\bin\sh.exe"'
        'if exist "%DIR%\node\node.exe" ('
        '  "%DIR%\node\node.exe" "%DIR%\lib\dist\penguin.js" %*'
        ') else ('
        '  node "%DIR%\lib\dist\penguin.js" %*'
        ')'
        'exit /b %ERRORLEVEL%'
      ) | Set-Content -LiteralPath $CmdShim -Encoding ascii
    }
    if (-not (Test-Path -LiteralPath $CmdShim)) { Fail "install incomplete: $CmdShim missing." }

    # Verify from the final path before deleting the backup. Keep stderr visible so platform
    # policy, permission and runtime errors are not disguised as an "unknown" version.
    # Windows PowerShell 5.1 turns native stderr into NativeCommandError records. Temporarily
    # keep those non-terminating so the real stderr stays visible and the exit code remains the
    # authoritative result; restore Stop immediately afterwards for installer operations.
    $PreviousErrorActionPreference = $ErrorActionPreference
    try {
      $ErrorActionPreference = "Continue"
      $VersionOutput = @(& $CmdShim --version)
      $VersionExitCode = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $PreviousErrorActionPreference
    }
    if ($VersionExitCode -ne 0) {
      Fail "installed PenguinHarness failed to run (exit code $VersionExitCode). See the error above."
    }
    $InstalledVersion = $VersionOutput | Select-Object -First 1
    if ([string]::IsNullOrWhiteSpace([string]$InstalledVersion)) {
      Fail "installed PenguinHarness returned an empty version."
    }
  } catch {
    $InstallFailure = $_
    try {
      Restore-PreviousInstall -InstallDir $InstallDir -OldDir $OldDir -MovedOld $MovedOld -MovedNew $MovedNew
      Write-Host "Previous PenguinHarness installation restored."
    } catch {
      # The backup stays: the next run finds it and finishes the restore (Restore-InterruptedSwaps).
      throw "error: installation failed and automatic rollback was incomplete; re-running the installer finishes restoring the previous installation. Original error: $($InstallFailure.Exception.Message) Rollback error: $($_.Exception.Message)"
    }
    throw $InstallFailure
  }

  # Committed: from here a killed run leaves a complete, verified install, and the next run only
  # deletes the backup.
  try { [IO.File]::WriteAllText((Join-Path $OldDir ".committed"), "") } catch {}
  if ($MovedOld.Count -gt 0) { Write-Host "Removing the previous version ..." }
  Remove-Item -LiteralPath $OldDir -Recurse -Force -ErrorAction SilentlyContinue
  if (Test-Path -LiteralPath $OldDir) {
    Write-Host "warning: could not fully remove $OldDir; the next install removes it."
  }
  # A backup an earlier interrupted run left and recovery could not put back is superseded now.
  Get-ChildItem -LiteralPath $InstallDir -Directory -Force -Filter ".old.*" -ErrorAction SilentlyContinue |
    ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
  # The download has done its job; keep it only when asked to.
  if (-not $UsingLocalArchive) {
    if ($KeepDownload) {
      Write-Host "Kept the download at $CachedZip"
    } else {
      Remove-Item -LiteralPath $CacheDir -Recurse -Force -ErrorAction SilentlyContinue
      $CacheParent = Join-Path $InstallDir ".cache"
      if ((Test-Path -LiteralPath $CacheParent) -and -not (Get-ChildItem -LiteralPath $CacheParent -Force)) {
        Remove-Item -LiteralPath $CacheParent -Force -ErrorAction SilentlyContinue
      }
    }
  }
  $InstallSucceeded = $true
} finally {
  if ($Tmp) { Remove-Item -LiteralPath $Tmp -Recurse -Force -ErrorAction SilentlyContinue }
  if ($Staging -and (Test-Path -LiteralPath $Staging)) {
    Remove-Item -LiteralPath $Staging -Recurse -Force -ErrorAction SilentlyContinue
  }
  if ($InstallLock) {
    if (-not $InstallSucceeded -and -not $UsingLocalArchive) {
      # Say what a re-run will reuse.
      if ((Test-Path -LiteralPath $CachedZip -PathType Leaf) -and (Test-Path -LiteralPath "$CachedZip.sha256")) {
        Write-Host "The verified download is kept; re-running the installer installs it without downloading again."
      } elseif ((Test-Path -LiteralPath $PartZip -PathType Leaf) -and (Get-Item -LiteralPath $PartZip).Length -gt 0) {
        Write-Host "The partial download ($(ConvertTo-Mb (Get-Item -LiteralPath $PartZip).Length) MB) is kept; re-running the installer resumes it."
      }
    }
    $InstallLock.Dispose()
    # A failed first install leaves no install directory behind, unless it holds a download to resume.
    if ($CreatedInstallDir -and -not $InstallSucceeded) {
      foreach ($Empty in @($CacheDir, (Join-Path $InstallDir ".cache"))) {
        if ((Test-Path -LiteralPath $Empty) -and -not (Get-ChildItem -LiteralPath $Empty -Force)) {
          Remove-Item -LiteralPath $Empty -Force -ErrorAction SilentlyContinue
        }
      }
      $Left = @(Get-ChildItem -LiteralPath $InstallDir -Force -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
      if ($Left.Count -eq 0 -or ($Left.Count -eq 1 -and $Left[0] -eq ".installer.lock")) {
        Remove-Item -LiteralPath $InstallDir -Recurse -Force -ErrorAction SilentlyContinue
      }
    }
  }
}

# --- User PATH: append <install>\bin once only after the installed command is known to work.
#     Go through the registry, not [Environment]::*EnvironmentVariable: GetEnvironmentVariable
#     expands REG_EXPAND_SZ and SetEnvironmentVariable writes back REG_SZ, which would
#     irreversibly hard-code a user's %USERPROFILE%-style Path entries. Read the raw
#     (unexpanded) value, append to it, and write it back with its original value kind.
#     The registry only exists on Windows; skip the block elsewhere (functional test runs
#     of this script on pwsh/Linux — where the old API was a silent no-op anyway). ---
#     -NoModifyPath skips it: `penguin` resolves to the first bin directory on the
#     Path, and a second installation's entry there would answer whenever the first is absent.
$BinDir = Join-Path $InstallDir "bin"
$PathUpdateMessage = ""
if (-not $NoModifyPath -and $env:OS -eq "Windows_NT") {
  $EnvKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("Environment", $true)
  if ($null -eq $EnvKey) { $EnvKey = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("Environment") }
  try {
    # Missing Path value: create it as REG_EXPAND_SZ (the kind Windows itself uses for Path).
    $Kind = [Microsoft.Win32.RegistryValueKind]::ExpandString
    try { $Kind = $EnvKey.GetValueKind("Path") } catch {}
    $RawPath = [string]$EnvKey.GetValue("Path", "", [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    # Membership is checked per entry after expansion, so both literal and %VAR%-style
    # spellings of the bin dir count as already present; the append itself stays raw.
    $OnPath = @($RawPath -split ";" | Where-Object { $_ } | ForEach-Object {
      [Environment]::ExpandEnvironmentVariables($_).TrimEnd("\")
    }) -contains $BinDir.TrimEnd("\")
    if (-not $OnPath) {
      $NewPath = if ($RawPath -and -not $RawPath.EndsWith(";")) { "$RawPath;$BinDir" } else { "$RawPath$BinDir" }
      $EnvKey.SetValue("Path", $NewPath, $Kind)
      # A raw registry write does not broadcast WM_SETTINGCHANGE, so Explorer — and every
      # terminal window launched from it afterwards — would keep the stale Path until the next
      # logon. Broadcast it the way [Environment]::SetEnvironmentVariable would; best-effort,
      # a failure only means new terminals need a fresh logon to see the Path.
      try {
        if (-not ("PenguinInstaller.NativeMethods" -as [type])) {
          Add-Type -Namespace PenguinInstaller -Name NativeMethods -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll", SetLastError = true, CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
public static extern System.IntPtr SendMessageTimeout(System.IntPtr hWnd, uint Msg, System.UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out System.UIntPtr lpdwResult);
'@
        }
        $BroadcastResult = [UIntPtr]::Zero
        # HWND_BROADCAST (0xffff), WM_SETTINGCHANGE (0x1a), SMTO_ABORTIFHUNG (0x2), 5s timeout.
        [PenguinInstaller.NativeMethods]::SendMessageTimeout([IntPtr]0xffff, 0x1a, [UIntPtr]::Zero,
          "Environment", 2, 5000, [ref]$BroadcastResult) | Out-Null
      } catch {
      }
      $PathUpdateMessage = "note: installation succeeded and $BinDir was appended to your user Path. Open a new terminal window so 'penguin' is found (a new tab of an already-running terminal keeps the old Path)."
    }
  } finally {
    $EnvKey.Close()
  }
}
# Make `penguin` work in this session too.
$PenguinCommand = "penguin"
if (-not $NoModifyPath) {
  if (($env:Path -split ";") -notcontains $BinDir) { $env:Path = "$env:Path;$BinDir" }
} else {
  $PenguinCommand = "& `"$(Join-Path $BinDir "penguin.cmd")`""
}

Write-Host ""
Write-Host "PenguinHarness $InstalledVersion installed to $InstallDir"
if ($PathUpdateMessage) {
  Write-Host ""
  Write-Host $PathUpdateMessage
}
Write-Host ""
Write-Host "Get started:"
Write-Host "  $PenguinCommand --help    # all commands"
Write-Host "  $PenguinCommand web       # start the Web UI at http://127.0.0.1:7364 (a first-login link is printed on first start)"
Write-Host "  $PenguinCommand server    # headless server (PORT / HOST to override)"
