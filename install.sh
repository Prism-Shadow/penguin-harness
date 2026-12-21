#!/bin/sh
# PenguinHarness one-line installer.
#
#   curl -fsSL https://github.com/Prism-Shadow/penguin-harness/releases/latest/download/install.sh | sh
#
# Options:
#   PENGUIN_VERSION=vX.Y.Z    choose a version (same as --version vX.Y.Z); a published Release
#                              installer defaults to its own version, an unstamped source copy to latest
#   PENGUIN_INSTALL_DIR=<dir> install dir; default ~/.penguin
#   PENGUIN_ARCHIVE=<file>    install a local Release archive without network access (same as --archive <file>)
#   PENGUIN_DOWNLOAD_SOURCE=auto|oss|github choose the online source; default auto (speed-probed,
#                              with the same-version other source as fallback)
#   PENGUIN_DOWNLOAD_SPEED_PROBE=0 disable same-version OSS/GitHub probe timing in auto mode
#   PENGUIN_DOWNLOAD_BASE_URL=<url> exact online asset directory selected by the stable forwarder
#   PENGUIN_DOWNLOAD_FALLBACK_BASE_URL=<url> fallback for PENGUIN_DOWNLOAD_BASE_URL
#   --universal               install the universal package (no bundled Node runtime; needs system Node >= 24)
#   --no-modify-path          do not put `penguin` on PATH (no ~/.local/bin/penguin symlink); for a second
#                              installation beside the one the command belongs to
#   --keep-download           keep the verified download in <install dir>/.cache/download after a successful
#                              install (by default it is deleted once the install works)
#   --manifest <path|url>     install or update from a pinned release manifest.json (requires --registry; packed POSIX installer)
#   --registry <url>          content-addressed blob registry base URL (HTTPS, or loopback HTTP fixture)
#   PENGUIN_HOME=<dir>        data root activated by --manifest (default ~/.penguin/data)
#   --start                   start the installed `bin/penguin server` after a successful install
#
# Each Release attaches exactly one artifact per target: penguin-<target>.tar.gz, a shallow
# installer bundle holding this script, the program payload (payload.tar.gz) and the payload's
# checksum. Online installs download that bundle and verify it against its published .sha256;
# offline installs transfer the same single file, extract it once and run the bundled
# ./install.sh, which installs the sibling payload with no network access. Both paths verify
# the payload checksum sealed inside the bundle before anything is staged. Releases up to
# v0.1.5 shipped the program tree directly (top-level penguin/); such archives are still
# accepted, from --version pins and --archive files alike.
#
# The data dir (~/.penguin/data) sits under the install home and is untouched by non-manifest reinstall/upgrade (which only replace bin/lib/web/node); --manifest explicitly activates the staged carried image in that stopped Home.
#
# Re-running after an interruption — Ctrl-C, a dropped ssh session, a killed process, a full disk —
# just works. A lock (flock, or a pid-checked lock directory where flock is missing) keeps two
# installs into one directory apart; the run that holds it first finishes or rolls back a swap an
# earlier run left half done, then removes that run's working directories. The download is kept in
# <install dir>/.cache/download, tied to the checksum it was started against rather than to the host
# that served it: an interrupted download resumes from either source, and a verified one is reused
# without downloading again. It is deleted once the install works.
#
# Docs: https://penguin.ooo/docs/quickstart-cli
set -eu

REPO="https://github.com/Prism-Shadow/penguin-harness"
OSS_ORIGIN="https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com"
OSS_RELEASE_ROOT="$OSS_ORIGIN/releases"
GITHUB_RELEASE_ROOT="$REPO/releases/download"
GITHUB_LATEST_BASE="$REPO/releases/latest/download"
VERSION="${PENGUIN_VERSION:-}"
INSTALL_DIR="${PENGUIN_INSTALL_DIR:-$HOME/.penguin}"
BIN_DIR="$HOME/.local/bin"
MODIFY_PATH=1
KEEP_DOWNLOAD=0
UNIVERSAL=0
ARCHIVE="${PENGUIN_ARCHIVE:-}"
MANIFEST_REQUESTED=0
if [ "${PENGUIN_MANIFEST+set}" = "set" ]; then
  MANIFEST_REQUESTED=1
  MANIFEST_SPEC="$PENGUIN_MANIFEST"
else
  MANIFEST_SPEC=""
fi
if [ "${PENGUIN_REGISTRY+set}" = "set" ]; then
  MANIFEST_REQUESTED=1
  REGISTRY_BASE="$PENGUIN_REGISTRY"
else
  REGISTRY_BASE=""
fi
MANIFEST_MODE=0
MANIFEST_HOST_VERSION=""
TARGET_HOME=""
ACTIVATE_HOME=0
HOME_ACTIVATING=0
HOME_ACT_ID=""
CARRIED_IMAGE_MOD_REL="lib/node_modules/@prismshadow/penguin-server/dist/carried-image.js"
START_SERVER=0
RUNTIME_PACKAGE_NAME=""
SOURCE_MODE="${PENGUIN_DOWNLOAD_SOURCE:-auto}"
DOWNLOAD_BASE_URL="${PENGUIN_DOWNLOAD_BASE_URL:-}"
DOWNLOAD_FALLBACK_BASE_URL="${PENGUIN_DOWNLOAD_FALLBACK_BASE_URL:-}"
DOWNLOAD_SPEED_PROBE="${PENGUIN_DOWNLOAD_SPEED_PROBE:-1}"
# Auto-mode source selection, one rule shared by install.sh, install.ps1 and the download page on
# penguin.ooo (packages/landing/src/lib/download-source.ts):
#
#   1. Measure GitHub on the release's large probe file. At or above
#      SPEED_PROBE_GITHUB_MIN_BYTES_PER_SECOND it wins outright and OSS is never touched.
#   2. Only below that is OSS measured, and it takes over only when it is more than
#      SPEED_PROBE_OSS_SWITCH_RATIO_PERCENT of GitHub — a mirror that is merely a little quicker
#      does not justify its bandwidth bill, and a slow GitHub download still resumes.
#
# GitHub is the free source, so every tie and every unmeasurable comparison stays there. The two
# constants are duplicated because these three implementations cannot import from each other — an
# installer is a standalone file fetched over the network. Change them in all three at once, which
# scripts/test-installer.sh pins.
#
# The total budget covers the whole probe: manifest, the small reachability pair, and up to two
# large probes. It is deliberately the sum of their caps, so the second large probe always gets its
# full window rather than being squeezed into declaring a healthy mirror unreachable.
SPEED_PROBE_MANIFEST_TIMEOUT_SECONDS=5
SPEED_PROBE_SMALL_TIMEOUT_SECONDS=5
SPEED_PROBE_LARGE_TIMEOUT_SECONDS=8
SPEED_PROBE_TOTAL_TIMEOUT_SECONDS=26
SPEED_PROBE_GITHUB_MIN_BYTES_PER_SECOND=262144
SPEED_PROBE_OSS_SWITCH_RATIO_PERCENT=150
SPEED_PROBE_STARTED_AT=0
SPEED_PROBE_ASSET_SIZE=""
DOWNLOAD_HASH=""
DOWNLOAD_REUSED=0
DOWNLOAD_RESUMED=0
PAYLOAD_NAME="payload.tar.gz"
# The release workflow replaces this token with the immutable tag before publishing both the
# standalone installer and the copies sealed inside the Linux, macOS and universal bundles.
EMBEDDED_RELEASE_VERSION="__PENGUIN_RELEASE_VERSION__"
# Stamped by scripts/pack-installer.mjs (installer SHA-512, optional HTTPS URL, target, and bootstrap runtime pin).
PINNED_INSTALLER_SHA512="__PENGUIN_INSTALLER_SHA512__"
PINNED_INSTALLER_URL="__PENGUIN_INSTALLER_URL__"
PINNED_TARGET="__PENGUIN_TARGET__"
PINNED_RUNTIME_VERSION="__PENGUIN_RUNTIME_VERSION__"
PINNED_RUNTIME_INTEGRITY="__PENGUIN_RUNTIME_INTEGRITY__"

fail() {
  echo "error: $1" >&2
  exit 1
}

validate_https_url() {
  case "$2" in
    https://*) ;;
    *) fail "$1 must be an absolute HTTPS URL" ;;
  esac
}

is_ascii_url() {
  [ -n "$1" ] || return 1
  LC_ALL=C awk -v u="$1" 'BEGIN { for (i = 1; i <= length(u); i++) { c = substr(u, i, 1); if (c < "!" || c > "~") exit 1 } }'
}

is_valid_https_url() {
  is_ascii_url "$1" || return 1
  case "$1" in https://*) ivhu_auth="${1#https://}" ;; *) return 1 ;; esac
  ivhu_auth="${ivhu_auth%%/*}"; ivhu_auth="${ivhu_auth%%\?*}"; ivhu_auth="${ivhu_auth%%#*}"
  case "$ivhu_auth" in '' | *@*) return 1 ;; esac
}

is_loopback_http_url() {
  is_ascii_url "$1" || return 1
  case "$1" in http://*) ilhu_auth="${1#http://}" ;; *) return 1 ;; esac
  ilhu_auth="${ilhu_auth%%/*}"; ilhu_auth="${ilhu_auth%%\?*}"; ilhu_auth="${ilhu_auth%%#*}"
  case "$ilhu_auth" in
    127.0.0.1 | localhost | '[::1]') return 0 ;;
    127.0.0.1:* | localhost:*) ilhu_port="${ilhu_auth#*:}" ;;
    '[::1]':*) ilhu_port="${ilhu_auth#'[::1]:'}" ;;
    *) return 1 ;;
  esac
  case "$ilhu_port" in '' | *[!0-9]*) return 1 ;; esac
  [ "$ilhu_port" -ge 1 ] && [ "$ilhu_port" -le 65535 ]
}

validate_registry_base() {
  vrb_url="$1"
  is_ascii_url "$vrb_url" || fail "--registry must be a valid URL without whitespace"
  case "$vrb_url" in *\?* | *#*) fail "--registry must not contain query or fragment" ;; esac
  while :; do
    case "$vrb_url" in */) vrb_url="${vrb_url%/}" ;; *) break ;; esac
  done
  if ! is_valid_https_url "$vrb_url" && ! is_loopback_http_url "$vrb_url"; then
    fail "--registry must be an HTTPS URL (plain HTTP is allowed only for loopback fixtures)"
  fi
  REGISTRY_BASE="$vrb_url"
}

is_release_tag() {
  case "$1" in
    v[0-9A-Za-z]* ) ;;
    *) return 1 ;;
  esac
  case "$1" in
    *[!0-9A-Za-z._-]*) return 1 ;;
  esac
  return 0
}

validate_release_tag() {
  is_release_tag "$1" || fail "invalid release version: $1"
}

download_source_label() {
  case "$1" in
    https://*.aliyuncs.com/*) printf '%s\n' "OSS mirror" ;;
    https://github.com/*) printf '%s\n' "GitHub" ;;
    *) printf '%s\n' "configured mirror" ;;
  esac
}

# --- Parse args (also passable via curl | sh -s -- --universal) ---
while [ $# -gt 0 ]; do
  case "$1" in
    --version)
      [ $# -ge 2 ] || fail "--version requires a value (e.g. --version v1.0.0)"
      VERSION="$2"
      shift 2
      ;;
    --universal)
      UNIVERSAL=1
      shift
      ;;
    --no-modify-path)
      MODIFY_PATH=0
      shift
      ;;
    --keep-download)
      KEEP_DOWNLOAD=1
      shift
      ;;
    --archive)
      [ $# -ge 2 ] || fail "--archive requires a path to a Release archive"
      ARCHIVE="$2"
      shift 2
      ;;
    --manifest)
      [ $# -ge 2 ] && [ -n "$2" ] || fail "--manifest requires a local path or HTTPS URL"
      MANIFEST_SPEC="$2"
      MANIFEST_REQUESTED=1
      shift 2
      ;;
    --manifest=*)
      MANIFEST_SPEC="${1#--manifest=}"
      [ -n "$MANIFEST_SPEC" ] || fail "--manifest requires a local path or HTTPS URL"
      MANIFEST_REQUESTED=1
      shift
      ;;
    --registry)
      [ $# -ge 2 ] && [ -n "$2" ] || fail "--registry requires a registry base URL"
      REGISTRY_BASE="$2"
      MANIFEST_REQUESTED=1
      shift 2
      ;;
    --registry=*)
      REGISTRY_BASE="${1#--registry=}"
      [ -n "$REGISTRY_BASE" ] || fail "--registry requires a registry base URL"
      MANIFEST_REQUESTED=1
      shift
      ;;
    --start)
      START_SERVER=1
      shift
      ;;
    *)
      fail "unknown option: $1"
      ;;
  esac
done

# --- Detect platform: Linux/Darwin x64/arm64; other platforms should use the universal package ---
TARGET="universal"
if [ "$UNIVERSAL" -eq 0 ]; then
  case "$(uname -s)" in
    Linux) os="linux" ;;
    Darwin) os="darwin" ;;
    *) fail "unsupported OS: $(uname -s). Install Node.js >= 24, then re-run with --universal." ;;
  esac
  case "$(uname -m)" in
    x86_64) arch="x64" ;;
    aarch64 | arm64) arch="arm64" ;;
    *) fail "unsupported architecture: $(uname -m). Install Node.js >= 24, then re-run with --universal." ;;
  esac
  TARGET="$os-$arch"
fi
ASSET="penguin-$TARGET.tar.gz"

if [ "$MANIFEST_REQUESTED" -eq 1 ]; then
  [ -n "$MANIFEST_SPEC" ] || fail "--manifest/PENGUIN_MANIFEST must not be empty (and requires --registry BASE)"
  [ -n "$REGISTRY_BASE" ] || fail "--registry/PENGUIN_REGISTRY must not be empty (and requires --manifest PATH_OR_HTTPS)"
  [ -z "$ARCHIVE" ] || fail "--manifest cannot be combined with --archive/PENGUIN_ARCHIVE"
  [ -z "$VERSION" ] || fail "--manifest cannot be combined with --version/PENGUIN_VERSION"
  [ "$UNIVERSAL" -eq 0 ] || fail "--manifest cannot be combined with --universal"
  case "$PINNED_TARGET" in
    linux-x64 | linux-arm64 | darwin-x64 | darwin-arm64) ;;
    *) fail "manifest mode requires packed install.sh with pinned POSIX target" ;;
  esac
  [ "$TARGET" = "$PINNED_TARGET" ] \
    || fail "packed installer targets $PINNED_TARGET, but this host is $TARGET"
  RUNTIME_PACKAGE_NAME="@prismshadow/penguin-runtime-node-$PINNED_TARGET"
  validate_registry_base "$REGISTRY_BASE"
  if [ "${PENGUIN_HOME+set}" = "set" ]; then
    [ -n "$PENGUIN_HOME" ] || fail "PENGUIN_HOME must not be empty"
    TARGET_HOME="$PENGUIN_HOME"
  else
    [ -n "${HOME:-}" ] || fail "HOME is not set; set HOME or PENGUIN_HOME"
    TARGET_HOME="$HOME/.penguin/data"
  fi
  case "$TARGET_HOME" in
    *'
'*) fail "PENGUIN_HOME must not contain newlines" ;;
  esac
  case "$TARGET_HOME" in
    /*) ;;
    *) TARGET_HOME="$(pwd)/$TARGET_HOME" ;;
  esac
  while [ "$TARGET_HOME" != "/" ]; do
    case "$TARGET_HOME" in
      */) TARGET_HOME="${TARGET_HOME%/}" ;;
      *) break ;;
    esac
  done
  MANIFEST_MODE=1
fi
if [ -n "$ARCHIVE" ] && [ -n "$VERSION" ]; then
  fail "--archive/PENGUIN_ARCHIVE cannot be combined with --version/PENGUIN_VERSION"
fi
if [ -n "$VERSION" ]; then
  validate_release_tag "$VERSION"
fi
case "$SOURCE_MODE" in
  auto | oss | github) ;;
  *) fail "PENGUIN_DOWNLOAD_SOURCE must be auto, oss, or github" ;;
esac
case "$DOWNLOAD_SPEED_PROBE" in
  0 | 1) ;;
  *) fail "PENGUIN_DOWNLOAD_SPEED_PROBE must be 0 or 1" ;;
esac
RESOLVED_RELEASE_VERSION="$VERSION"
if [ -z "$RESOLVED_RELEASE_VERSION" ] && is_release_tag "$EMBEDDED_RELEASE_VERSION"; then
  RESOLVED_RELEASE_VERSION="$EMBEDDED_RELEASE_VERSION"
fi
if [ -n "$DOWNLOAD_BASE_URL" ]; then
  DOWNLOAD_BASE_URL="${DOWNLOAD_BASE_URL%/}"
  validate_https_url PENGUIN_DOWNLOAD_BASE_URL "$DOWNLOAD_BASE_URL"
  if [ -n "$DOWNLOAD_FALLBACK_BASE_URL" ]; then
    DOWNLOAD_FALLBACK_BASE_URL="${DOWNLOAD_FALLBACK_BASE_URL%/}"
    validate_https_url PENGUIN_DOWNLOAD_FALLBACK_BASE_URL "$DOWNLOAD_FALLBACK_BASE_URL"
  fi
else
  DOWNLOAD_FALLBACK_BASE_URL=""
fi

# --- Universal package precheck: system Node >= 24 (platform packages bundle the runtime, so exempt) ---
if [ "$UNIVERSAL" -eq 1 ]; then
  command -v node >/dev/null 2>&1 \
    || fail "the universal package needs Node.js >= 24 on PATH (none found)."
  node_version="$(node --version)" # e.g. v24.18.0
  v="${node_version#v}"
  major="${v%%.*}"
  if [ "$major" -lt 24 ]; then
    fail "the universal package needs Node.js >= 24, found $node_version."
  fi
fi

# The working directory lives inside the install home, not in /tmp: the bundle, the payload
# and the unpacked program tree add up to well over a gigabyte, and on many small Linux servers
# /tmp is a tmpfs, where every byte written is RAM that cannot be reclaimed (a 2 GB machine
# without swap thrashes until it stops responding). Beside the install it is also on the same
# filesystem as the final directories, so staging and the swap are renames rather than copies.
# It is made once the install lock is held (below), so a sweep of stale working directories can
# never remove a live one.
CREATED_INSTALL_DIR=0
[ -d "$INSTALL_DIR" ] || CREATED_INSTALL_DIR=1
mkdir -p "$INSTALL_DIR" || fail "cannot create the install directory $INSTALL_DIR"
LOCK_FILE="$INSTALL_DIR/.installer.lock"
LOCK_DIR="$INSTALL_DIR/.installer.lock.d"
LOCK_KIND=""
CACHE_DIR="$INSTALL_DIR/.cache/download"
BLOB_CACHE_DIR="$INSTALL_DIR/.cache/blobs"
CACHED_ARCHIVE="$CACHE_DIR/$ASSET"
PART_ARCHIVE="$CACHED_ARCHIVE.part"
TMP=""
STAGING=""
OLD_DIR=""
SWAP_ACTIVE=0
MOVED_OLD=""
MOVED_NEW=""
# What a failure message can promise about re-running: set once the download is kept on disk.
RESUME_HINT=""
# Set when an error line already said how re-running continues, so cleanup does not repeat it.
RESUME_SAID=0
DROP_CACHE_ON_FAIL=0
LOCAL_ARCHIVE=0

# Moves one directory to a new location even when the directory inode itself cannot be renamed
# — a mount point, a process's CWD, or a filesystem that pins in-use directories (overlayfs
# under Docker reports EBUSY when `penguin update` replaces the very lib/ its own process runs
# from). Strategies, in order: plain rename; per-entry renames into a fresh or existing
# destination; per-entry copy with the source entry removed (POSIX keeps an unlinked-but-open
# file valid for the process using it). A pinned, now-empty source directory is left in place
# and reused by the incoming move.
relocate_dir() {
  rl_src="$1"
  rl_dst="$2"
  if [ ! -e "$rl_dst" ] && mv "$rl_src" "$rl_dst" 2>/dev/null; then
    return 0
  fi
  [ -d "$rl_src" ] || return 1
  mkdir -p "$rl_dst" || return 1
  rl_failed=0
  for rl_entry in "$rl_src"/* "$rl_src"/.[!.]* "$rl_src"/..?*; do
    [ -e "$rl_entry" ] || [ -L "$rl_entry" ] || continue
    if ! mv "$rl_entry" "$rl_dst/" 2>/dev/null; then
      cp -Rp "$rl_entry" "$rl_dst/" || rl_failed=1
      rm -rf "$rl_entry" || rl_failed=1
    fi
  done
  [ "$rl_failed" -eq 0 ] || return 1
  [ -z "$(ls -A "$rl_src" 2>/dev/null)" ] || return 1
  rmdir "$rl_src" 2>/dev/null || :
  return 0
}

run_carried_image_cli() {
  rci_node="$1"
  rci_mod="$2"
  shift 2
  "$rci_node" --input-type=module -e \
    'import path from "node:path"; import { pathToFileURL } from "node:url"; const mod = await import(pathToFileURL(path.resolve(process.argv[1])).href); process.exitCode = await mod.runCarriedImageCli(process.argv.slice(2));' \
    -- "$rci_mod" "$@"
}

# True only when $1 is genuinely absent (under an accessible directory ancestor) or an
# existing, non-symlink, accessible, completely empty directory.
is_pristine_empty_home() {
  iph_path="$1"
  case "$iph_path" in
    '' | */. | */..) return 1 ;;
  esac
  [ ! -L "$iph_path" ] || return 1
  if [ -e "$iph_path" ]; then
    [ -d "$iph_path" ] && [ -r "$iph_path" ] && [ -x "$iph_path" ] || return 1
    for iph_entry in "$iph_path"/* "$iph_path"/.[!.]* "$iph_path"/..?*; do
      [ -e "$iph_entry" ] || [ -L "$iph_entry" ] || continue
      return 1
    done
    return 0
  fi
  iph_anc="$iph_path"
  while [ "$iph_anc" != "/" ]; do
    iph_anc="$(dirname -- "$iph_anc")"
    if [ -L "$iph_anc" ] && [ ! -e "$iph_anc" ]; then
      return 1
    fi
    if [ -e "$iph_anc" ]; then
      [ -d "$iph_anc" ] && [ -x "$iph_anc" ] || return 1
      return 0
    fi
  done
  return 0
}

new_activation_id() {
  nai_hex=""
  if [ -r /dev/urandom ]; then
    nai_hex="$(od -An -tx1 -N8 /dev/urandom 2>/dev/null | tr -d ' \t\r\n')"
  fi
  case "$nai_hex" in
    '' | *[!0-9a-f]*) nai_hex="$(date +%s 2>/dev/null || printf 0)-$$" ;;
  esac
  printf '%s\n' "$nai_hex"
}

# Shared commit/rollback decision for an active or interrupted Home activation.
# Returns: 0 = committed, 10 = definite uncommitted (persisted `rollback` in journal), 1 = indeterminate.
resolve_home_swap_decision() {
  rhs_old="$1"
  rhs_home="$2"
  rhs_activation="${3:-}"
  if [ -n "$rhs_old" ] && [ -f "$rhs_old/.committed" ]; then
    return 0
  fi
  if [ -z "$rhs_activation" ] \
    || [ ! -x "$INSTALL_DIR/node/bin/node" ] \
    || [ ! -f "$INSTALL_DIR/$CARRIED_IMAGE_MOD_REL" ] \
    || [ -L "$INSTALL_DIR/$CARRIED_IMAGE_MOD_REL" ]; then
    return 1
  fi
  rhs_status=0
  run_carried_image_cli "$INSTALL_DIR/node/bin/node" "$INSTALL_DIR/$CARRIED_IMAGE_MOD_REL" \
    verify-committed "$rhs_home" "$INSTALL_DIR/lib/dist/hmr" "$rhs_activation" || rhs_status=$?
  if [ "$rhs_status" -eq 0 ]; then
    [ -z "$rhs_old" ] || : > "$rhs_old/.committed" 2>/dev/null || :
    return 0
  fi
  if [ "$rhs_status" -eq 10 ]; then
    [ -n "$rhs_old" ] && [ -f "$rhs_old/.swap-journal" ] || return 1
    if ! grep -qx "rollback" "$rhs_old/.swap-journal" 2>/dev/null; then
      printf 'rollback\n' >> "$rhs_old/.swap-journal" || return 1
    fi
    return 10
  fi
  return 1
}

rollback_install() {
  rollback_failed=0
  for d in $MOVED_NEW; do
    # Clearing may leave a pinned-but-empty directory husk; the restore below reuses it.
    rm -rf "$INSTALL_DIR/$d" 2>/dev/null || :
    if [ -e "$INSTALL_DIR/$d" ] && [ -n "$(ls -A "$INSTALL_DIR/$d" 2>/dev/null)" ]; then
      rollback_failed=1
    fi
  done
  for d in $MOVED_OLD; do
    if [ -e "$OLD_DIR/$d" ]; then
      relocate_dir "$OLD_DIR/$d" "$INSTALL_DIR/$d" || rollback_failed=1
    fi
  done
  if [ "$rollback_failed" -ne 0 ]; then
    # The backup stays where it is: the next run finds it and finishes the restore (see
    # recover_interrupted_swaps), so nothing has to be put back by hand.
    echo "error: automatic rollback was incomplete; re-running the installer finishes restoring the previous installation." >&2
    return 1
  fi
  echo "Previous PenguinHarness installation restored." >&2
}

# Size of a file in bytes (0 when it does not exist).
file_bytes() {
  if [ -f "$1" ]; then
    wc -c < "$1" | tr -d ' '
  else
    printf '%s\n' 0
  fi
}

kb_to_mb() {
  printf '%s\n' "$(( ($1 + 1023) / 1024 ))"
}

cleanup() {
  status=$?
  trap - EXIT HUP INT TERM
  set +e
  rollback_ok=1
  if [ "$SWAP_ACTIVE" -eq 1 ]; then
    if [ "$HOME_ACTIVATING" -eq 1 ]; then
      cl_decision=0
      resolve_home_swap_decision "$OLD_DIR" "$TARGET_HOME" "$HOME_ACT_ID" || cl_decision=$?
      if [ "$cl_decision" -eq 10 ]; then
        rollback_install || rollback_ok=0
      elif [ "$cl_decision" -ne 0 ]; then
        # Indeterminate: keep journal & backup intact without mutation.
        rollback_ok=0
      fi
    elif [ -z "$OLD_DIR" ] || [ ! -f "$OLD_DIR/.committed" ]; then
      rollback_install || rollback_ok=0
    fi
  fi
  [ -z "$TMP" ] || rm -rf "$TMP"
  [ -z "$STAGING" ] || rm -rf "$STAGING"
  if [ -n "$OLD_DIR" ] && [ "$rollback_ok" -eq 1 ]; then
    rm -rf "$OLD_DIR"
  fi
  if [ "$DROP_CACHE_ON_FAIL" -eq 1 ] && [ "$LOCAL_ARCHIVE" -eq 0 ]; then
    rm -f "$CACHED_ARCHIVE" "$CACHED_ARCHIVE.sha256"
    RESUME_SAID=1
  fi
  if [ "$status" -ne 0 ] && [ -n "$LOCK_KIND" ]; then
    case "$status" in
      129 | 130 | 143) echo "Installation interrupted." >&2 ;;
    esac
    # Say what a re-run will reuse, unless the error above already did.
    if [ "$RESUME_SAID" -eq 0 ]; then
      if [ -f "$CACHED_ARCHIVE" ] && [ -f "$CACHED_ARCHIVE.sha256" ]; then
        echo "The verified download is kept; re-running the installer installs it without downloading again." >&2
      elif [ "$(file_bytes "$PART_ARCHIVE")" -gt 0 ]; then
        echo "The partial download ($(kb_to_mb $(( $(file_bytes "$PART_ARCHIVE") / 1024 ))) MB) is kept; re-running the installer resumes it." >&2
      fi
    fi
  fi
  [ "$LOCK_KIND" != "dir" ] || rm -rf "$LOCK_DIR"
  # A failed first install leaves no install home behind, unless it holds a download to resume
  # (rmdir only removes empty directories).
  if [ "$status" -ne 0 ] && [ "$CREATED_INSTALL_DIR" -eq 1 ] && [ -n "$LOCK_KIND" ]; then
    rmdir "$BLOB_CACHE_DIR" "$CACHE_DIR" "$INSTALL_DIR/.cache" 2>/dev/null
    if [ "$(ls -A "$INSTALL_DIR" 2>/dev/null)" = ".installer.lock" ]; then
      rm -f "$LOCK_FILE"
    fi
    rmdir "$INSTALL_DIR" 2>/dev/null
  fi
  exit "$status"
}

trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

# --- One install at a time per install directory. flock(1) where it exists (Linux, BusyBox): the
#     lock belongs to the open file and is released by the kernel however the run ends, SIGKILL
#     and power loss included, so the lock file itself is never removed. Elsewhere (macOS) a lock
#     directory holding the owner's pid: a lock whose owner is gone was left by a killed run and
#     is taken over. ---
lock_owner_alive() {
  case "$1" in
    '' | *[!0-9]*) return 1 ;;
  esac
  # kill -0 answers "not permitted" for another user's live process, which ps still lists.
  kill -0 "$1" 2>/dev/null || ps -p "$1" >/dev/null 2>&1 || return 1
  # After a restart the pid may belong to an unrelated program; an installer runs in a shell.
  loa_command="$(ps -p "$1" -o comm= 2>/dev/null | sed 's/^ *//; s/ *$//')"
  case "${loa_command##*/}" in
    '' | *sh | busybox) return 0 ;;
    *) return 1 ;;
  esac
}

lock_refused() {
  fail "another PenguinHarness install into $INSTALL_DIR is running${1:+ (process $1)}. Let it finish; run this installer again only if that one fails."
}

acquire_install_lock() {
  if command -v flock >/dev/null 2>&1; then
    exec 9>>"$LOCK_FILE" || fail "cannot create the install lock in $INSTALL_DIR"
    if ! flock -n 9; then
      lock_refused "$(sed -n '1p' "$LOCK_FILE" 2>/dev/null)"
    fi
    LOCK_KIND="flock"
    # For the message a refused second run prints; the lock does not depend on it.
    printf '%s\n' "$$" > "$LOCK_FILE" 2>/dev/null || :
    return 0
  fi
  al_attempts=0
  while ! mkdir "$LOCK_DIR" 2>/dev/null; do
    al_attempts=$((al_attempts + 1))
    [ "$al_attempts" -le 3 ] || fail "cannot take the install lock $LOCK_DIR"
    al_pid="$(sed -n '1p' "$LOCK_DIR/pid" 2>/dev/null || :)"
    if [ -z "$al_pid" ]; then
      # Made a moment ago by a run that has not written its pid yet, or by one killed in between.
      sleep 1
      al_pid="$(sed -n '1p' "$LOCK_DIR/pid" 2>/dev/null || :)"
    fi
    lock_owner_alive "$al_pid" && lock_refused "$al_pid"
    # The owner is gone: rename the stale lock away before removing it, so a concurrent taker
    # cannot remove the lock this run is about to make.
    al_stale="$LOCK_DIR.stale.$$"
    if mv "$LOCK_DIR" "$al_stale" 2>/dev/null; then
      rm -rf "$al_stale"
    fi
  done
  LOCK_KIND="dir"
  printf '%s\n' "$$" > "$LOCK_DIR/pid" || fail "cannot write the install lock in $INSTALL_DIR"
}

# --- A swap an earlier run started and never finished (killed, or the machine lost power). The
#     swap moves the current bin/lib/web/node into .old.<pid>/ and then the new ones in, writing
#     each new directory's name to .old.<pid>/.swap-journal before it moves it, and marks the
#     backup .committed once the installed command has run from its final path. So:
#       - committed: the new version is complete and verified; the backup is only deleted;
#       - journal, not committed: roll back — remove what the journal names, move the backup in;
#       - no journal (a run of an installer older than the journal): restore only the
#         directories that are missing, never replacing one that is there.
#     Either way the previous version runs again, and the install that follows replaces it. ---
recover_interrupted_swaps() {
  for rs_old in "$INSTALL_DIR"/.old.*; do
    [ -d "$rs_old" ] || continue
    if [ -f "$rs_old/.committed" ]; then
      rm -rf "$rs_old"
      continue
    fi
    rs_home=""
    rs_activation=""
    rs_rollback_marked=0
    if [ -f "$rs_old/.swap-journal" ]; then
      while IFS= read -r rs_line; do
        case "$rs_line" in
          home=*) rs_home="${rs_line#home=}" ;;
          activation=*) rs_activation="${rs_line#activation=}" ;;
          rollback) rs_rollback_marked=1 ;;
        esac
      done < "$rs_old/.swap-journal"
    fi
    if [ -n "$rs_home" ] && [ "$rs_rollback_marked" -eq 0 ]; then
      rs_decision=0
      resolve_home_swap_decision "$rs_old" "$rs_home" "$rs_activation" || rs_decision=$?
      if [ "$rs_decision" -eq 0 ]; then
        rm -rf "$rs_old"
        continue
      elif [ "$rs_decision" -ne 10 ]; then
        fail "interrupted install backup $rs_old could not verify Home activation for $rs_home; backup and journal kept intact in $INSTALL_DIR."
      fi
    fi
    echo "Restoring the installation an interrupted install left half replaced ..."
    rs_journal=0
    if [ -f "$rs_old/.swap-journal" ]; then
      rs_journal=1
      while IFS= read -r rs_d; do
        case "$rs_d" in
          bin | lib | web | node) rm -rf "$INSTALL_DIR/$rs_d" 2>/dev/null || : ;;
        esac
      done < "$rs_old/.swap-journal"
    fi
    rs_failed=0
    for rs_d in bin lib web node; do
      [ -e "$rs_old/$rs_d" ] || continue
      if [ "$rs_journal" -eq 1 ] || [ ! -e "$INSTALL_DIR/$rs_d" ]; then
        relocate_dir "$rs_old/$rs_d" "$INSTALL_DIR/$rs_d" || rs_failed=1
      fi
    done
    # A backup that could not be put back stays for the install below to supersede; it is
    # removed once that install succeeds.
    [ "$rs_failed" -ne 0 ] || rm -rf "$rs_old"
  done
}

# The working directories of an earlier 0.2.22-or-older installer (`mktemp -d` under TMPDIR or
# /tmp) and of a machine install's carried package (penguin-release.XXXXXX). A killed run leaves
# them behind, and on a tmpfs /tmp they hold RAM until the next reboot — often enough to make the
# next install fail. One is removed only when it is this user's, holds nothing but what those runs
# write, and nothing in it has changed for an hour (an old installer has no lock to ask).
is_stale_legacy_work_dir() {
  lw_dir="$1"
  [ -d "$lw_dir" ] && [ ! -L "$lw_dir" ] || return 1
  [ "$(ls -ldn "$lw_dir" 2>/dev/null | awk '{ print $3 }')" = "$(id -u)" ] || return 1
  lw_payload=0
  for lw_entry in "$lw_dir"/* "$lw_dir"/.[!.]* "$lw_dir"/..?*; do
    [ -e "$lw_entry" ] || [ -L "$lw_entry" ] || continue
    case "${lw_entry##*/}" in
      penguin-*.tar.gz | penguin) lw_payload=1 ;;
      bundle)
        lw_payload=1
        for lw_inner in "$lw_entry"/* "$lw_entry"/.[!.]* "$lw_entry"/..?*; do
          [ -e "$lw_inner" ] || [ -L "$lw_inner" ] || continue
          case "${lw_inner##*/}" in
            install.sh | payload.tar.gz | payload.tar.gz.sha256) ;;
            *) return 1 ;;
          esac
        done
        ;;
      penguin-*.tar.gz.sha256 | latest.json | release-download-manifest.tsv | probe-*) ;;
      *) return 1 ;;
    esac
  done
  [ "$lw_payload" -eq 1 ] || return 1
  # Both tests must answer: a find without -mmin prints nothing, which reads as "in use".
  [ -n "$(find "$lw_dir" -prune -mmin +60 2>/dev/null)" ] || return 1
  [ -z "$(find "$lw_dir" -mmin -60 2>/dev/null | sed -n '1p')" ] || return 1
  return 0
}

sweep_stale_work() {
  ss_said=0
  ss_archive_dir=""
  if [ -n "$ARCHIVE" ] && [ -f "$ARCHIVE" ]; then
    ss_archive_dir="$(CDPATH= cd "$(dirname "$ARCHIVE")" && pwd)"
  fi
  # This installer's own: the lock is held, so no live run owns any of them.
  for ss_dir in "$INSTALL_DIR"/.install.* "$INSTALL_DIR"/.staging.* "$BLOB_CACHE_DIR"/*.part.*; do
    [ -e "$ss_dir" ] || [ -L "$ss_dir" ] || continue
    if [ "$ss_said" -eq 0 ]; then
      echo "Removing files left by an earlier interrupted install ..."
      ss_said=1
    fi
    rm -rf "$ss_dir"
  done
  ss_roots="${TMPDIR:-/tmp}"
  [ "${TMPDIR:-/tmp}" = "/tmp" ] || ss_roots="$ss_roots /tmp"
  for ss_root in $ss_roots; do
    [ -d "$ss_root" ] || continue
    for ss_dir in "${ss_root%/}"/tmp.* "${ss_root%/}"/penguin-release.*; do
      [ -d "$ss_dir" ] || continue
      [ "$ss_dir" != "$ss_archive_dir" ] || continue
      is_stale_legacy_work_dir "$ss_dir" || continue
      if [ "$ss_said" -eq 0 ]; then
        echo "Removing files left by an earlier interrupted install ..."
        ss_said=1
      fi
      rm -rf "$ss_dir" 2>/dev/null || :
    done
  done
}

# --- Free space. Every figure is in KiB, from `df -Pk` on the filesystem that holds the install
#     directory, where everything this installer writes goes (the download, the payload taken out
#     of the bundle and the unpacked program; nothing goes to TMPDIR). An upgrade needs no room for
#     the previous version, which is renamed aside rather than copied. ---
# A program tree is about 2.5 times its gzip payload (0.2.22 linux-x64: 353 MB -> 882 MB on disk).
EXTRACT_RATIO_PERCENT=260

free_kb() {
  df -Pk "$1" 2>/dev/null | awk 'NR == 2 && $4 ~ /^[0-9]+$/ { print $4 }'
}

mount_point_of() {
  df -Pk "$1" 2>/dev/null | awk 'NR == 2 { m = $6; for (i = 7; i <= NF; i++) m = m " " $i; print m }'
}

disk_full_fail() {
  dff_mount="$(mount_point_of "$INSTALL_DIR")"
  RESUME_SAID=1
  fail "not enough disk space on ${dff_mount:-the filesystem} that holds $INSTALL_DIR: the install needs about $(kb_to_mb "$1") MB free there, and $(kb_to_mb "$2") MB is free. Free up space, then run the installer again; ${RESUME_HINT:-this run downloaded nothing yet.}"
}

# Fails, with both figures, when the install directory's filesystem has less than $1 KiB free.
require_free_kb() {
  rfk_free="$(free_kb "$INSTALL_DIR")"
  [ -n "$rfk_free" ] || return 0
  [ "$rfk_free" -ge "$1" ] || disk_full_fail "$1" "$rfk_free"
}

# What unpacking an archive of $1 bytes will write: the payload taken out of a bundle (about the
# bundle's own size; none for a program archive, $2 = program) plus the program tree, with 5 %
# headroom for filesystem overhead.
unpack_need_kb() {
  unk_kb=$(( $1 / 1024 ))
  unk_payload_kb=$unk_kb
  [ "${2:-bundle}" != "program" ] || unk_payload_kb=0
  printf '%s\n' "$(( (unk_payload_kb + unk_kb * EXTRACT_RATIO_PERCENT / 100) * 105 / 100 ))"
}

# The uncompressed size of a gzip file in bytes, from its trailer (`gzip -l`), or empty where
# gzip cannot list (BusyBox).
gzip_uncompressed_bytes() {
  gzip -l "$1" 2>/dev/null | awk 'NR == 2 && $2 ~ /^[0-9]+$/ { print $2 }'
}

# A tar step failed. A full disk is reported as such, with the room the remaining steps need,
# measured after this step's partial output is gone; anything else names the step. Both say what
# a re-run reuses.
extract_failed() {
  ef_step="$1"
  ef_need_kb="$2"
  shift 2
  rm -rf "$@" 2>/dev/null || :
  ef_free="$(free_kb "$INSTALL_DIR")"
  if [ -n "$ef_free" ] && [ "$ef_free" -lt "$ef_need_kb" ]; then
    disk_full_fail "$ef_need_kb" "$ef_free"
  fi
  RESUME_SAID=1
  fail "$ef_step failed (tar's message is above). Run the installer again; ${RESUME_HINT:-it starts over cleanly.}"
}

acquire_install_lock
recover_interrupted_swaps
sweep_stale_work
TMP="$(mktemp -d "$INSTALL_DIR/.install.XXXXXX")" \
  || fail "cannot create a working directory in $INSTALL_DIR"

# Verifies file $1 against the sha256sum-format file $2 ($3 names the layer in messages).
# Checksums are never optional: every install path either downloads the published .sha256 or
# reads the one sealed inside the bundle.
verify_sha256() {
  vs_expected="$(awk 'NR == 1 { print $1 }' "$2" | tr 'A-F' 'a-f')"
  [ -n "$vs_expected" ] || fail "checksum file is empty or malformed: $2"
  if command -v sha256sum >/dev/null 2>&1; then
    vs_actual="$(sha256sum "$1" | awk '{ print $1 }')"
  elif command -v shasum >/dev/null 2>&1; then
    vs_actual="$(shasum -a 256 "$1" | awk '{ print $1 }')"
  else
    fail "sha256sum or shasum is required for checksum verification"
  fi
  [ "$vs_actual" = "$vs_expected" ] || fail "checksum mismatch for $3."
  echo "$3 checksum OK."
}

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{ print $1 }'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{ print $1 }'
  else
    fail "sha256sum or shasum is required for checksum verification"
  fi
}

sha512_file() {
  if command -v sha512sum >/dev/null 2>&1; then
    sha512sum "$1" | awk '{ print $1 }' | tr 'A-F' 'a-f'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 512 "$1" | awk '{ print $1 }' | tr 'A-F' 'a-f'
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha512 "$1" | awk '{ print $NF }' | tr 'A-F' 'a-f'
  else
    fail "sha512sum, shasum, or openssl is required for SHA-512 verification"
  fi
}

file_matches_sha512() {
  [ -f "$1" ] && [ ! -L "$1" ] && [ "$(sha512_file "$1")" = "$2" ]
}

# Decodes sha512-<base64> SRI to 128 lowercase hex chars via standard Linux base64/od tools.
sri_sha512_to_hex() {
  sth_b64="${1#sha512-}"
  [ "$1" != "$sth_b64" ] || return 1
  if command -v base64 >/dev/null 2>&1; then
    sth_hex="$(printf '%s\n' "$sth_b64" | base64 -d 2>/dev/null | od -An -tx1 -v | tr -d ' \t\r\n')"
  elif command -v openssl >/dev/null 2>&1; then
    sth_hex="$(printf '%s' "$sth_b64" | openssl base64 -d -A 2>/dev/null | od -An -tx1 -v | tr -d ' \t\r\n')"
  else
    fail "base64 or openssl is required for SHA-512 SRI verification"
  fi
  case "$sth_hex" in '' | *[!0-9a-f]*) return 1 ;; esac
  [ "${#sth_hex}" -eq 128 ] || return 1
  printf '%s\n' "$sth_hex"
}

sri_sha512_to_blob_key() {
  ssbk_b64="${1#sha512-}"
  printf '%s\n' "${ssbk_b64%==}" | tr '+/' '-_'
}

curl_safe_url() {
  csu_url="$1"; csu_out="$2"; csu_mode="$3"
  if [ "$csu_mode" = "manifest" ]; then
    set -- --connect-timeout 10 --max-time 30
  else
    set -- --connect-timeout 10 --speed-limit 1024 --speed-time 30
  fi
  if is_valid_https_url "$csu_url"; then
    curl -fsSL --proto '=https' --proto-redir '=https' "$@" "$csu_url" -o "$csu_out"
    return $?
  fi
  is_loopback_http_url "$csu_url" || fail "disallowed URL (HTTPS required, or loopback HTTP fixture): $csu_url"
  csu_code="$(curl -fsS --proto '=http' --max-redirs 0 "$@" -w '%{http_code}' "$csu_url" -o "$csu_out")" || { rm -f "$csu_out"; return 1; }
  case "$csu_code" in
    2??) ;;
    3??) rm -f "$csu_out"; fail "refused HTTP redirect ($csu_code) for loopback URL: $csu_url" ;;
    *) rm -f "$csu_out"; fail "unexpected HTTP status ($csu_code) for loopback URL: $csu_url" ;;
  esac
}

fetch_manifest_file() {
  fmf_src="$1"; fmf_dst="$2"
  case "$fmf_src" in
    https://* | http://*)
      is_valid_https_url "$fmf_src" || is_loopback_http_url "$fmf_src" \
        || fail "--manifest must be a local file or HTTPS URL (plain HTTP is allowed only for loopback fixtures)"
      echo "Downloading release manifest $fmf_src ..."
      curl_safe_url "$fmf_src" "$fmf_dst" manifest || fail "failed to download manifest from $fmf_src"
      ;;
    file://*)
      fmf_path="${fmf_src#file://}"
      case "$fmf_path" in localhost/*) fmf_path="/${fmf_path#localhost/}" ;; /*) ;; *) fail "invalid file:// manifest URL: $fmf_src" ;; esac
      [ -f "$fmf_path" ] || fail "manifest file not found: $fmf_path"
      cp "$fmf_path" "$fmf_dst" || fail "cannot copy manifest file: $fmf_path"
      ;;
    *://*) fail "--manifest has unsupported URL scheme: $fmf_src" ;;
    *)
      [ -f "$fmf_src" ] || fail "manifest file not found: $fmf_src"
      cp "$fmf_src" "$fmf_dst" || fail "cannot copy manifest file: $fmf_src"
      ;;
  esac
}

# Manifest-mode --version contract: exact X, vX, or vX-g<hex> against the host row pin.
cli_version_matches_host_pin() {
  cvm_actual="$1"
  cvm_expected="$2"
  [ -n "$cvm_expected" ] || return 1
  if [ "$cvm_actual" = "$cvm_expected" ] || [ "$cvm_actual" = "v$cvm_expected" ]; then
    return 0
  fi
  cvm_prefix="v$cvm_expected-g"
  case "$cvm_actual" in
    "$cvm_prefix"*)
      cvm_hex="${cvm_actual#"$cvm_prefix"}"
      case "$cvm_hex" in
        '' | *[!0123456789abcdefABCDEF]*) return 1 ;;
        *) return 0 ;;
      esac
      ;;
  esac
  return 1
}

# Copies sibling installer.mjs (or fetches optional pinned HTTPS URL) into $TMP and verifies SHA-512.
stage_verified_installer() {
  case "$PINNED_INSTALLER_SHA512" in '' | *[!0123456789abcdef]*) fail "manifest mode requires packed install.sh with SHA-512 pin" ;; esac
  [ "${#PINNED_INSTALLER_SHA512}" -eq 128 ] || fail "manifest mode requires packed install.sh with SHA-512 pin"
  VERIFIED_INSTALLER="$(CDPATH= cd -- "$TMP" && pwd -P)/installer.mjs"
  svi_sibling=""
  if [ -f "$0" ] && [ "$(basename -- "$0")" = "install.sh" ]; then
    svi_sibling="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)/installer.mjs"
  fi
  if [ -n "$svi_sibling" ] && { [ -e "$svi_sibling" ] || [ -L "$svi_sibling" ]; }; then
    [ -f "$svi_sibling" ] || fail "sibling installer.mjs is not a regular file: $svi_sibling"
    cat < "$svi_sibling" > "$VERIFIED_INSTALLER" || fail "failed to copy sibling installer.mjs"
  elif [ -n "$PINNED_INSTALLER_URL" ]; then
    is_valid_https_url "$PINNED_INSTALLER_URL" || fail "pinned installer URL must be HTTPS"
    curl_safe_url "$PINNED_INSTALLER_URL" "$VERIFIED_INSTALLER" blob || fail "failed to download pinned installer.mjs"
  else
    fail "manifest mode requires sibling installer.mjs next to install.sh or a build-time HTTPS installer URL"
  fi
  file_matches_sha512 "$VERIFIED_INSTALLER" "$PINNED_INSTALLER_SHA512" \
    || fail "SHA-512 checksum mismatch for installer.mjs."
}

# Extracts only the regular package/bin/node binary from the SHA-512-verified runtime tarball.
extract_runtime_node() {
  ern_blob="$1"; ern_dir="$2"
  ern_list="$TMP/runtime-entry.list"
  tar -tvzf "$ern_blob" package/bin/node > "$ern_list" 2>/dev/null \
    || fail "runtime package missing package/bin/node"
  LC_ALL=C awk '
    { if (substr($0, 1, 1) != "-") { err = 1; exit 1 }; n++ }
    END { if (err || n != 1) exit 1 }
  ' "$ern_list" || fail "runtime entry package/bin/node must be a single regular file"
  mkdir -p "$ern_dir"
  tar -xzf "$ern_blob" -C "$ern_dir" package/bin/node \
    || fail "failed to extract runtime node binary"
  [ -d "$ern_dir/package" ] && [ ! -L "$ern_dir/package" ] \
    && [ -d "$ern_dir/package/bin" ] && [ ! -L "$ern_dir/package/bin" ] \
    && [ -f "$ern_dir/package/bin/node" ] && [ ! -L "$ern_dir/package/bin/node" ] && [ -x "$ern_dir/package/bin/node" ] \
    || fail "extracted runtime node binary is invalid"
}

# Stages $TMP/penguin/{bin,lib,web,node} from a pinned manifest.json using verified installer.mjs and pinned runtime node.
stage_from_manifest() {
  stage_verified_installer
  case "$PINNED_RUNTIME_VERSION" in
    '' | '__PENGUIN_RUNTIME_VERSION__' | *[!0-9A-Za-z.+-]*)
      fail "manifest mode requires packed install.sh with pinned runtime version"
      ;;
  esac
  RUNTIME_HEX="$(sri_sha512_to_hex "$PINNED_RUNTIME_INTEGRITY")" \
    || fail "manifest mode requires packed install.sh with pinned runtime SHA-512"
  RUNTIME_KEY="$(sri_sha512_to_blob_key "$PINNED_RUNTIME_INTEGRITY")"

  MANIFEST_LOCAL="$TMP/manifest.json"
  fetch_manifest_file "$MANIFEST_SPEC" "$MANIFEST_LOCAL"

  RUNTIME_BLOB="$BLOB_CACHE_DIR/sha512-$RUNTIME_KEY.tgz"
  mkdir -p "$BLOB_CACHE_DIR" || fail "cannot create blob cache directory in $INSTALL_DIR"
  if file_matches_sha512 "$RUNTIME_BLOB" "$RUNTIME_HEX"; then
    echo "Using cached runtime $RUNTIME_PACKAGE_NAME@$PINNED_RUNTIME_VERSION ..."
  else
    rm -rf "$RUNTIME_BLOB"
    RUNTIME_URL="$REGISTRY_BASE/blob/v1/sha512:$RUNTIME_KEY"
    RUNTIME_PART="$BLOB_CACHE_DIR/sha512-$RUNTIME_KEY.part.$$"
    rm -f "$RUNTIME_PART"
    echo "Downloading runtime $RUNTIME_PACKAGE_NAME@$PINNED_RUNTIME_VERSION ..."
    curl_safe_url "$RUNTIME_URL" "$RUNTIME_PART" blob \
      || { rm -f "$RUNTIME_PART"; fail "failed to download runtime blob from $RUNTIME_URL"; }
    if ! file_matches_sha512 "$RUNTIME_PART" "$RUNTIME_HEX"; then
      rm -f "$RUNTIME_PART"
      fail "SHA-512 checksum mismatch for runtime $RUNTIME_PACKAGE_NAME@$PINNED_RUNTIME_VERSION."
    fi
    echo "Runtime checksum OK."
    mv -f "$RUNTIME_PART" "$RUNTIME_BLOB" \
      || { rm -f "$RUNTIME_PART"; fail "cannot write runtime blob into $BLOB_CACHE_DIR"; }
  fi

  RUNTIME_DIR="$TMP/runtime"
  extract_runtime_node "$RUNTIME_BLOB" "$RUNTIME_DIR"

  BOOTSTRAP_STAGE="$TMP/bootstrap-stage"
  mkdir -p "$BOOTSTRAP_STAGE"
  echo "Staging PenguinHarness from pinned manifest ..."
  MANIFEST_HOST_VERSION="$("$RUNTIME_DIR/package/bin/node" "$VERIFIED_INSTALLER" \
    "$MANIFEST_LOCAL" "$REGISTRY_BASE" "$BOOTSTRAP_STAGE" "$BLOB_CACHE_DIR" \
    "$PINNED_RUNTIME_VERSION" "$PINNED_RUNTIME_INTEGRITY")" \
    || fail "pinned installer failed."
  case "$MANIFEST_HOST_VERSION" in
    '' | *[!0-9A-Za-z.+-]*) fail "pinned installer returned invalid host version." ;;
  esac
  rm -rf "$RUNTIME_DIR"

  mv "$BOOTSTRAP_STAGE/penguin" "$TMP/penguin" || fail "cannot move staged tree inside $TMP"
  rm -rf "$BOOTSTRAP_STAGE"
}

is_positive_integer() {
  case "$1" in
    '' | *[!0-9]*) return 1 ;;
    0) return 1 ;;
    *) return 0 ;;
  esac
}

speed_probe_now_seconds() {
  date +%s 2>/dev/null || printf '%s\n' 0
}

speed_probe_remaining_seconds() {
  brs_now="$(speed_probe_now_seconds)"
  case "$brs_now:$SPEED_PROBE_STARTED_AT" in
    *[!0-9:]* | :* | *:) printf '%s\n' "$SPEED_PROBE_TOTAL_TIMEOUT_SECONDS"; return 0 ;;
  esac
  brs_elapsed=$((brs_now - SPEED_PROBE_STARTED_AT))
  brs_remaining=$((SPEED_PROBE_TOTAL_TIMEOUT_SECONDS - brs_elapsed))
  if [ "$brs_remaining" -gt 0 ]; then
    printf '%s\n' "$brs_remaining"
  else
    printf '%s\n' 0
  fi
}

speed_probe_curl_timeout() {
  bct_cap="$1"
  bct_remaining="$(speed_probe_remaining_seconds)"
  [ "$bct_remaining" -gt 0 ] || return 1
  if [ "$bct_remaining" -lt "$bct_cap" ]; then
    printf '%s\n' "$bct_remaining"
  else
    printf '%s\n' "$bct_cap"
  fi
}

load_release_download_manifest() {
  lrdm_tag="$1"
  lrdm_manifest="$TMP/release-download-manifest.tsv"
  rm -f "$lrdm_manifest"
  if lrdm_timeout="$(speed_probe_curl_timeout "$SPEED_PROBE_MANIFEST_TIMEOUT_SECONDS")" \
    && curl -fsSL --connect-timeout "$lrdm_timeout" --max-time "$lrdm_timeout" "$OSS_RELEASE_ROOT/$lrdm_tag/release-download-manifest.tsv" -o "$lrdm_manifest" 2>/dev/null; then
    :
  elif lrdm_timeout="$(speed_probe_curl_timeout "$SPEED_PROBE_MANIFEST_TIMEOUT_SECONDS")" \
    && curl -fsSL --connect-timeout "$lrdm_timeout" --max-time "$lrdm_timeout" "$GITHUB_RELEASE_ROOT/$lrdm_tag/release-download-manifest.tsv" -o "$lrdm_manifest" 2>/dev/null; then
    :
  else
    return 1
  fi

  lrdm_expected_header="$(printf 'penguin-release-download-manifest\t1\t%s' "$lrdm_tag")"
  [ "$(sed -n '1p' "$lrdm_manifest")" = "$lrdm_expected_header" ] || return 1

  SPEED_PROBE_SMALL_PROBE="$(awk -F '\t' '$1 == "probe" && $2 == "small" { print $3; exit }' "$lrdm_manifest")"
  SPEED_PROBE_SMALL_SIZE="$(awk -F '\t' '$1 == "probe" && $2 == "small" { print $4; exit }' "$lrdm_manifest")"
  SPEED_PROBE_SMALL_HASH="$(awk -F '\t' '$1 == "probe" && $2 == "small" { print $5; exit }' "$lrdm_manifest")"
  SPEED_PROBE_LARGE_PROBE="$(awk -F '\t' '$1 == "probe" && $2 == "large" { print $3; exit }' "$lrdm_manifest")"
  SPEED_PROBE_LARGE_SIZE="$(awk -F '\t' '$1 == "probe" && $2 == "large" { print $4; exit }' "$lrdm_manifest")"
  SPEED_PROBE_LARGE_HASH="$(awk -F '\t' '$1 == "probe" && $2 == "large" { print $5; exit }' "$lrdm_manifest")"
  # Not part of the decision — an integrity check that this manifest belongs to a release which
  # actually carries this target's bundle, so a mismatched manifest cannot steer the probe.
  SPEED_PROBE_ASSET_SIZE="$(awk -F '\t' -v asset="$ASSET" '$1 == "asset" && $2 == asset { print $3; exit }' "$lrdm_manifest")"

  for lrdm_file in "$SPEED_PROBE_SMALL_PROBE" "$SPEED_PROBE_LARGE_PROBE"; do
    case "$lrdm_file" in
      *[!A-Za-z0-9._+-]* | *..* | '') return 1 ;;
    esac
  done
  is_positive_integer "$SPEED_PROBE_SMALL_SIZE" || return 1
  is_positive_integer "$SPEED_PROBE_LARGE_SIZE" || return 1
  is_positive_integer "$SPEED_PROBE_ASSET_SIZE" || return 1
  case "$SPEED_PROBE_SMALL_HASH:$SPEED_PROBE_LARGE_HASH" in
    *[!0-9a-f:]* | *::* | :* | *:) return 1 ;;
  esac
  [ "${#SPEED_PROBE_SMALL_HASH}" -eq 64 ] || return 1
  [ "${#SPEED_PROBE_LARGE_HASH}" -eq 64 ] || return 1
  return 0
}

probe_download_source() {
  pds_label="$1"
  pds_base="$2"
  pds_file="$3"
  pds_size="$4"
  pds_hash="$5"
  pds_metrics="$6"
  pds_timeout_cap="${7:-$SPEED_PROBE_SMALL_TIMEOUT_SECONDS}"
  pds_body="$TMP/probe-$pds_label-$pds_file"
  pds_write="$pds_metrics.tmp"
  rm -f "$pds_body" "$pds_metrics" "$pds_write"
  pds_timeout="$(speed_probe_curl_timeout "$pds_timeout_cap")" || {
    printf '%s\n' "fail" > "$pds_metrics"
    return 0
  }
  if curl -fsSL --connect-timeout "$pds_timeout" --max-time "$pds_timeout" -H "Accept-Encoding: identity" \
      -w '%{time_starttransfer} %{time_total} %{speed_download}' \
      "$pds_base/$pds_file" -o "$pds_body" > "$pds_write" 2>/dev/null; then
    pds_actual_size="$(wc -c < "$pds_body" | tr -d ' ')"
    pds_actual_hash="$(sha256_file "$pds_body" | tr 'A-F' 'a-f')"
    if [ "$pds_actual_size" = "$pds_size" ] && [ "$pds_actual_hash" = "$pds_hash" ]; then
      read pds_start pds_total pds_speed < "$pds_write" || :
      case "$pds_start:$pds_total" in
        *[!0-9.:]* | :* | *:) printf '%s\n' "fail" > "$pds_metrics" ;;
        *) printf '%s %s %s %s\n' "ok" "$pds_start" "$pds_total" "${pds_speed:-0}" > "$pds_metrics" ;;
      esac
    else
      printf '%s\n' "fail" > "$pds_metrics"
    fi
  else
    printf '%s\n' "fail" > "$pds_metrics"
  fi
}

run_probe_pair() {
  rpp_file="$1"
  rpp_size="$2"
  rpp_hash="$3"
  OSS_PROBE_METRICS="$TMP/probe-oss-$rpp_file.metrics"
  GITHUB_PROBE_METRICS="$TMP/probe-github-$rpp_file.metrics"
  probe_download_source oss "$OSS_SPEED_PROBE_BASE_URL" "$rpp_file" "$rpp_size" "$rpp_hash" "$OSS_PROBE_METRICS" &
  rpp_oss_pid=$!
  probe_download_source github "$GITHUB_SPEED_PROBE_BASE_URL" "$rpp_file" "$rpp_size" "$rpp_hash" "$GITHUB_PROBE_METRICS" &
  rpp_github_pid=$!
  wait "$rpp_oss_pid" 2>/dev/null || :
  wait "$rpp_github_pid" 2>/dev/null || :
}

probe_status() {
  ps_file="$1"
  if [ -f "$ps_file" ]; then
    awk 'NR == 1 { print $1 }' "$ps_file"
  else
    printf '%s\n' "fail"
  fi
}

# Throughput a completed probe measured, in whole bytes per second; 0 when it did not complete,
# which sorts it below any real measurement in the comparison below.
probe_bytes_per_second() {
  pbs_metrics="$1"
  if [ ! -f "$pbs_metrics" ]; then
    printf '%s\n' 0
    return 0
  fi
  awk 'NR == 1 && $1 == "ok" && $4 + 0 > 0 { printf "%d\n", $4 + 0; measured = 1 }
       END { if (!measured) print 0 }' "$pbs_metrics"
}

# The shared rule, in one place: GitHub clears the minimum and wins outright, otherwise the mirror
# has to beat it by the switch ratio to take over. A POSIX shell has no floating point, so the ratio
# is applied to the GitHub side as an integer percent — scaling the mirror's side instead could
# overflow a 32-bit shell on a fast link, while this one is bounded by the minimum itself.
select_speed_probe_source() {
  ssp_github_speed="$1"
  ssp_oss_speed="$2"
  if [ "$ssp_github_speed" -ge "$SPEED_PROBE_GITHUB_MIN_BYTES_PER_SECOND" ]; then
    printf '%s\n' "github"
  elif [ "$ssp_oss_speed" -gt "$((ssp_github_speed * SPEED_PROBE_OSS_SWITCH_RATIO_PERCENT / 100))" ]; then
    printf '%s\n' "oss"
  else
    printf '%s\n' "github"
  fi
}

speed_probe_release_sources() {
  brs_tag="$1"
  SPEED_PROBE_BASE_URL=""
  SPEED_PROBE_FALLBACK_BASE_URL=""
  OSS_SPEED_PROBE_BASE_URL="$OSS_RELEASE_ROOT/$brs_tag"
  GITHUB_SPEED_PROBE_BASE_URL="$GITHUB_RELEASE_ROOT/$brs_tag"
  SPEED_PROBE_STARTED_AT="$(speed_probe_now_seconds)"

  load_release_download_manifest "$brs_tag" || return 1
  echo "Testing OSS mirror and GitHub download sources ..."

  run_probe_pair "$SPEED_PROBE_SMALL_PROBE" "$SPEED_PROBE_SMALL_SIZE" "$SPEED_PROBE_SMALL_HASH"
  brs_oss_small="$(probe_status "$OSS_PROBE_METRICS")"
  brs_github_small="$(probe_status "$GITHUB_PROBE_METRICS")"

  if [ "$brs_oss_small" != "ok" ] && [ "$brs_github_small" = "ok" ]; then
    SPEED_PROBE_BASE_URL="$GITHUB_SPEED_PROBE_BASE_URL"
    SPEED_PROBE_FALLBACK_BASE_URL="$OSS_SPEED_PROBE_BASE_URL"
    echo "Selected GitHub (OSS mirror probe unavailable)."
    return 0
  fi
  if [ "$brs_oss_small" = "ok" ] && [ "$brs_github_small" != "ok" ]; then
    SPEED_PROBE_BASE_URL="$OSS_SPEED_PROBE_BASE_URL"
    SPEED_PROBE_FALLBACK_BASE_URL="$GITHUB_SPEED_PROBE_BASE_URL"
    echo "Selected OSS mirror (GitHub probe unavailable)."
    return 0
  fi
  if [ "$brs_oss_small" != "ok" ] && [ "$brs_github_small" != "ok" ]; then
    return 1
  fi

  GITHUB_PROBE_METRICS="$TMP/probe-github-$SPEED_PROBE_LARGE_PROBE.metrics"
  probe_download_source github "$GITHUB_SPEED_PROBE_BASE_URL" "$SPEED_PROBE_LARGE_PROBE" "$SPEED_PROBE_LARGE_SIZE" "$SPEED_PROBE_LARGE_HASH" "$GITHUB_PROBE_METRICS" "$SPEED_PROBE_LARGE_TIMEOUT_SECONDS"
  brs_github_speed="$(probe_bytes_per_second "$GITHUB_PROBE_METRICS")"

  # OSS is measured only once GitHub has failed the minimum: above it GitHub has already won, and
  # the mirror's bandwidth is not spent on a probe that could not change the answer. Probing runs
  # one source at a time on purpose — two concurrent transfers share the link and would each read
  # as half as fast, which an absolute threshold cannot tolerate.
  brs_oss_speed=0
  if [ "$brs_github_speed" -lt "$SPEED_PROBE_GITHUB_MIN_BYTES_PER_SECOND" ]; then
    OSS_PROBE_METRICS="$TMP/probe-oss-$SPEED_PROBE_LARGE_PROBE.metrics"
    probe_download_source oss "$OSS_SPEED_PROBE_BASE_URL" "$SPEED_PROBE_LARGE_PROBE" "$SPEED_PROBE_LARGE_SIZE" "$SPEED_PROBE_LARGE_HASH" "$OSS_PROBE_METRICS" "$SPEED_PROBE_LARGE_TIMEOUT_SECONDS"
    brs_oss_speed="$(probe_bytes_per_second "$OSS_PROBE_METRICS")"
  fi

  brs_choice="$(select_speed_probe_source "$brs_github_speed" "$brs_oss_speed")"
  if [ "$brs_choice" = "github" ]; then
    SPEED_PROBE_BASE_URL="$GITHUB_SPEED_PROBE_BASE_URL"
    SPEED_PROBE_FALLBACK_BASE_URL="$OSS_SPEED_PROBE_BASE_URL"
    if [ "$brs_github_speed" -ge "$SPEED_PROBE_GITHUB_MIN_BYTES_PER_SECOND" ]; then
      echo "Selected GitHub (meets minimum download speed)."
    else
      echo "Selected GitHub (the OSS mirror was not enough faster to be worth switching)."
    fi
  else
    SPEED_PROBE_BASE_URL="$OSS_SPEED_PROBE_BASE_URL"
    SPEED_PROBE_FALLBACK_BASE_URL="$GITHUB_SPEED_PROBE_BASE_URL"
    echo "Selected OSS mirror (clearly faster than GitHub here)."
  fi
  return 0
}

file_matches_sha256() {
  [ -f "$1" ] && [ "$(sha256_file "$1" | tr 'A-F' 'a-f')" = "$2" ]
}

# The size a URL answers with, in bytes, or empty. Asked only to word a full-disk error when the
# release manifest did not already say.
remote_size_bytes() {
  curl -fsSIL --connect-timeout 5 --max-time 15 "$1" 2>/dev/null \
    | tr -d '\r' | awk 'tolower($1) == "content-length:" && $2 ~ /^[0-9]+$/ { size = $2 } END { if (size != "") print size }'
}

# Runs curl into the part file, appending (`-C -`) when $3 is "resume". A write failure (curl's
# 23) is a full disk far more often than anything else, and is reported as one when the
# filesystem is nearly out of room.
curl_part() {
  cp_url="$1"
  cp_status=0
  if [ "$2" = "resume" ]; then
    curl -fSL --progress-bar -C - --connect-timeout 5 --speed-limit 65536 --speed-time 20 "$cp_url" -o "$PART_ARCHIVE" \
      || cp_status=$?
  else
    curl -fSL --progress-bar --connect-timeout 5 --speed-limit 65536 --speed-time 20 "$cp_url" -o "$PART_ARCHIVE" \
      || cp_status=$?
  fi
  if [ "$cp_status" -eq 23 ]; then
    cp_free="$(free_kb "$INSTALL_DIR")"
    if [ -n "$cp_free" ] && [ "$cp_free" -lt 102400 ]; then
      cp_total="${SPEED_PROBE_ASSET_SIZE:-}"
      [ -n "$cp_total" ] || cp_total="$(remote_size_bytes "$cp_url")"
      [ -n "$cp_total" ] || cp_total="$(file_bytes "$PART_ARCHIVE")"
      cp_done="$(file_bytes "$PART_ARCHIVE")"
      cp_left=$((cp_total - cp_done))
      [ "$cp_left" -ge 0 ] || cp_left=0
      disk_full_fail "$(( cp_left / 1024 + $(unpack_need_kb "$cp_total") ))" "$cp_free"
    fi
  fi
  return "$cp_status"
}

# Downloads the bundle's published checksum, then the bundle into the download cache. Transport
# failures may try a same-version fallback (return 1); checksum failures are handled by the
# caller and always abort rather than being hidden by a different source.
#
# The checksum comes first because it is what a kept download belongs to: a verified archive with
# that checksum is reused as it is, and a part started against it resumes with `curl -C -`,
# whichever source served the first bytes — the OSS mirror carries the same bytes as GitHub. A
# part that belongs to another checksum (another version) is discarded.
download_release_pair() {
  drp_base="$1"
  drp_label="$(download_source_label "$drp_base")"
  rm -f "$TMP/$ASSET.sha256"
  curl -fsSL --connect-timeout 5 --speed-limit 1024 --speed-time 20 "$drp_base/$ASSET.sha256" -o "$TMP/$ASSET.sha256" \
    || return 1
  DOWNLOAD_HASH="$(awk 'NR == 1 { print $1 }' "$TMP/$ASSET.sha256" | tr 'A-F' 'a-f')"
  case "$DOWNLOAD_HASH" in
    '' | *[!0-9a-f]*) fail "checksum file is empty or malformed: $ASSET.sha256" ;;
  esac
  mkdir -p "$CACHE_DIR" || fail "cannot create the download cache in $INSTALL_DIR"
  if [ -f "$CACHED_ARCHIVE" ] && [ "$(sed -n '1p' "$CACHED_ARCHIVE.sha256" 2>/dev/null)" = "$DOWNLOAD_HASH" ]; then
    echo "Using cached download $ASSET ..."
    DOWNLOAD_REUSED=1
    return 0
  fi
  rm -f "$CACHED_ARCHIVE" "$CACHED_ARCHIVE.sha256"
  drp_offset=0
  if [ -f "$PART_ARCHIVE" ] && [ "$(sed -n '1p' "$PART_ARCHIVE.sha256" 2>/dev/null)" = "$DOWNLOAD_HASH" ]; then
    drp_offset="$(file_bytes "$PART_ARCHIVE")"
  else
    rm -f "$PART_ARCHIVE" "$PART_ARCHIVE.sha256"
  fi
  # Fail before downloading when the whole install cannot fit: the rest of the download, the
  # payload taken out of it and the program tree. The size is the release manifest's, which the
  # source test read; without it the check waits until the archive is on disk.
  if is_positive_integer "${SPEED_PROBE_ASSET_SIZE:-}"; then
    drp_left=$((SPEED_PROBE_ASSET_SIZE - drp_offset))
    [ "$drp_left" -ge 0 ] || drp_left=0
    [ "$drp_offset" -eq 0 ] || RESUME_HINT="the part already downloaded is kept and resumes."
    require_free_kb "$(( drp_left / 1024 + $(unpack_need_kb "$SPEED_PROBE_ASSET_SIZE") ))"
  fi
  printf '%s\n' "$DOWNLOAD_HASH" > "$PART_ARCHIVE.sha256" \
    || fail "cannot write to the download cache in $INSTALL_DIR"
  RESUME_HINT="the part already downloaded is kept and resumes."
  if [ "$drp_offset" -gt 0 ]; then
    DOWNLOAD_RESUMED=1
    echo "Downloading $ASSET from $drp_label (resuming at $(kb_to_mb $((drp_offset / 1024))) MB) ..."
    drp_status=0
    curl_part "$drp_base/$ASSET" resume || drp_status=$?
    [ "$drp_status" -ne 0 ] || return 0
    # The resume itself can be what failed: a range past the end because the part is already
    # whole (416, which -f turns into 22), a server that ignores ranges (33), a bad resume (36).
    case "$drp_status" in
      22 | 33 | 36) ;;
      *) return 1 ;;
    esac
    ! file_matches_sha256 "$PART_ARCHIVE" "$DOWNLOAD_HASH" || return 0
    echo "The partial download cannot be resumed from $drp_label; downloading it again ..."
    rm -f "$PART_ARCHIVE"
    DOWNLOAD_RESUMED=0
  else
    echo "Downloading $ASSET from $drp_label ..."
  fi
  curl_part "$drp_base/$ASSET" fresh || return 1
  return 0
}

# Downloads (or reuses) the bundle and verifies it against the published checksum, leaving it in
# the cache as $CACHED_ARCHIVE. A kept file that turns out not to match — a part whose tail a
# power loss garbled, a cached archive damaged on disk — is discarded and downloaded once more
# from scratch; a fresh download that does not match aborts.
fetch_verified_bundle() {
  fvb_round=1
  while :; do
    DOWNLOAD_REUSED=0
    DOWNLOAD_RESUMED=0
    if ! download_release_pair "$BASE_URL"; then
      if [ -n "$FALLBACK_BASE_URL" ] && [ "$FALLBACK_BASE_URL" != "$BASE_URL" ]; then
        echo "Primary download source unavailable; trying $(download_source_label "$FALLBACK_BASE_URL") ..."
        DOWNLOAD_REUSED=0
        DOWNLOAD_RESUMED=0
        download_release_pair "$FALLBACK_BASE_URL" \
          || fail "download failed from both the primary source and its fallback. Check your network, then retry."
      else
        fail "download failed from $(download_source_label "$BASE_URL"). Check the version tag and your network, then retry."
      fi
    fi
    fvb_file="$PART_ARCHIVE"
    [ "$DOWNLOAD_REUSED" -eq 0 ] || fvb_file="$CACHED_ARCHIVE"
    if file_matches_sha256 "$fvb_file" "$DOWNLOAD_HASH"; then
      echo "Bundle checksum OK."
      if [ "$DOWNLOAD_REUSED" -eq 0 ]; then
        # Only a verified file takes the final name, so a later run can trust it by its sidecar.
        mv -f "$PART_ARCHIVE.sha256" "$CACHED_ARCHIVE.sha256" \
          && mv -f "$PART_ARCHIVE" "$CACHED_ARCHIVE" \
          || fail "cannot write to the download cache in $INSTALL_DIR"
      fi
      RESUME_HINT="the verified download is kept, so it is not downloaded again."
      return 0
    fi
    rm -f "$fvb_file" "$fvb_file.sha256"
    if [ "$fvb_round" -eq 1 ] && { [ "$DOWNLOAD_REUSED" -eq 1 ] || [ "$DOWNLOAD_RESUMED" -eq 1 ]; }; then
      echo "The kept download did not match its checksum; downloading it again ..."
      fvb_round=2
      continue
    fi
    RESUME_HINT=""
    fail "checksum mismatch for Bundle."
  done
}

# Resolves the OSS mirror's latest immutable tag. The advertised base URL must exactly match
# the expected bucket path so metadata cannot redirect downloads to an arbitrary host.
get_oss_latest_tag() {
  gol_manifest="$1"
  rm -f "$gol_manifest"
  curl -fsSL --connect-timeout 3 --max-time 8 "$OSS_ORIGIN/latest.json" -o "$gol_manifest" 2>/dev/null \
    || return 1
  gol_schema_version="$(sed -n 's/.*"schemaVersion":[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$gol_manifest" | head -n 1)"
  gol_candidate_tag="$(sed -n 's/.*"tag":[[:space:]]*"\([^"]*\)".*/\1/p' "$gol_manifest" | head -n 1)"
  gol_candidate_base="$(sed -n 's/.*"releaseBaseUrl":[[:space:]]*"\([^"]*\)".*/\1/p' "$gol_manifest" | head -n 1)"
  [ "$gol_schema_version" = "1" ] \
    && is_release_tag "$gol_candidate_tag" \
    && [ "$gol_candidate_base" = "$OSS_RELEASE_ROOT/$gol_candidate_tag" ] \
    || return 1
  printf '%s\n' "$gol_candidate_tag"
}

# --- Resolve the program payload. Three entries converge on PAYLOAD_PATH:
#     (a) bundled offline: this script sits next to payload.tar.gz in an extracted bundle;
#     (b) --archive <file>: a local installer bundle, or a payload/legacy program archive;
#     (c) online: download penguin-<target>.tar.gz and verify it, then open it.
#     A bundle is recognized by containing payload.tar.gz at its top level; anything else is a
#     program archive (payload.tar.gz itself, or a pre-0.1.6 release archive) whose top level
#     is penguin/. ---
LOCAL_ARCHIVE=0
ARCHIVE_SHAPE=""
ARCHIVE_PATH=""
ARCHIVE_NAME=""
PAYLOAD_PATH=""
BUNDLE_DIR=""

# Sibling pickup engages only for a real file actually named install.sh — the name it carries
# inside a bundle. A forwarder or `curl | sh` run never satisfies that (no file, or a random
# temp name), so an online installer cannot be steered by archives someone planted next to a
# temporary script in a shared directory.
if [ "$MANIFEST_MODE" -eq 1 ]; then
  stage_from_manifest
else
SIBLING_PAYLOAD=""
if [ -z "$ARCHIVE" ] && [ -f "$0" ] && [ "$(basename "$0")" = "install.sh" ]; then
  script_dir="$(CDPATH= cd "$(dirname "$0")" && pwd)"
  if [ -f "$script_dir/$PAYLOAD_NAME" ]; then
    SIBLING_PAYLOAD="$script_dir/$PAYLOAD_NAME"
  fi
fi

if [ -n "$SIBLING_PAYLOAD" ]; then
  # (a) Extracted bundle: install the sibling payload; no network access at all.
  [ -z "$VERSION" ] \
    || fail "--version/PENGUIN_VERSION cannot be combined with the bundled offline installer"
  echo "Using bundled payload $SIBLING_PAYLOAD ..."
  [ -f "$SIBLING_PAYLOAD.sha256" ] \
    || fail "offline checksum file not found: $SIBLING_PAYLOAD.sha256"
  verify_sha256 "$SIBLING_PAYLOAD" "$SIBLING_PAYLOAD.sha256" "Payload"
  PAYLOAD_PATH="$SIBLING_PAYLOAD"
  ARCHIVE_NAME="$PAYLOAD_NAME"
  LOCAL_ARCHIVE=1
  RESUME_HINT="it reads the same payload again."
elif [ -n "$ARCHIVE" ]; then
  # (b) Explicit local archive; its shape is probed below.
  [ -f "$ARCHIVE" ] || fail "local archive not found: $ARCHIVE"
  archive_name="${ARCHIVE##*/}"
  archive_dir="$(CDPATH= cd "$(dirname "$ARCHIVE")" && pwd)"
  ARCHIVE_PATH="$archive_dir/$archive_name"
  ARCHIVE_NAME="$archive_name"
  LOCAL_ARCHIVE=1
  RESUME_HINT="it reads the same archive again."
  echo "Using local archive $ARCHIVE_PATH ..."
else
  # (c) Online: explicit forwarder/configured URLs win. Otherwise a stamped Release installer
  #     uses its own immutable version: auto prefers OSS and falls back only to the same GitHub
  #     tag. An unstamped source-tree installer resolves latest.json first so it also locks one
  #     version before downloading assets.
  FALLBACK_BASE_URL="$DOWNLOAD_FALLBACK_BASE_URL"
  if [ -n "$DOWNLOAD_BASE_URL" ]; then
    BASE_URL="$DOWNLOAD_BASE_URL"
  elif [ "$SOURCE_MODE" = "github" ]; then
    if [ -n "$RESOLVED_RELEASE_VERSION" ]; then
      BASE_URL="$GITHUB_RELEASE_ROOT/$RESOLVED_RELEASE_VERSION"
    else
      BASE_URL="$GITHUB_LATEST_BASE"
    fi
  else
    SELECTED_TAG="$RESOLVED_RELEASE_VERSION"
    if [ -z "$SELECTED_TAG" ]; then
      SELECTED_TAG="$(get_oss_latest_tag "$TMP/latest.json" || :)"
    fi
    if [ -n "$SELECTED_TAG" ]; then
      BASE_URL="$OSS_RELEASE_ROOT/$SELECTED_TAG"
      if [ "$SOURCE_MODE" = "auto" ] && [ -z "$FALLBACK_BASE_URL" ]; then
        FALLBACK_BASE_URL="$GITHUB_RELEASE_ROOT/$SELECTED_TAG"
      fi
      if [ "$SOURCE_MODE" = "auto" ] && [ "$DOWNLOAD_SPEED_PROBE" = "1" ] && [ -z "$DOWNLOAD_BASE_URL" ]; then
        if speed_probe_release_sources "$SELECTED_TAG"; then
          BASE_URL="$SPEED_PROBE_BASE_URL"
          FALLBACK_BASE_URL="$SPEED_PROBE_FALLBACK_BASE_URL"
        else
          echo "Download source test was inconclusive; using OSS with same-version GitHub fallback."
        fi
      fi
    elif [ "$SOURCE_MODE" = "oss" ]; then
      fail "the OSS mirror is unavailable or its release metadata is invalid."
    else
      BASE_URL="$GITHUB_LATEST_BASE"
    fi
  fi
  ARCHIVE_PATH="$CACHED_ARCHIVE"
  ARCHIVE_NAME="$ASSET"
  fetch_verified_bundle
fi

if [ -z "$PAYLOAD_PATH" ]; then
  # The shape is read from the archive's first MiB only. A bundle's entries are three files and
  # the payload's header follows at most the installer script, so it always falls inside that
  # window; listing the whole archive instead would decompress all of it once more before the
  # real extraction (`head` never fills on four entries, so it cannot cut the listing short).
  if gzip -dc "$ARCHIVE_PATH" 2>/dev/null | head -c 1048576 | tar -tf - 2>/dev/null \
    | grep -qE "^(\./)?$PAYLOAD_NAME\$"; then
    ARCHIVE_SHAPE="bundle"
  else
    ARCHIVE_SHAPE="program"
  fi
  if [ "$ARCHIVE_SHAPE" = "bundle" ]; then
    # A local bundle is self-verifying through its sealed payload checksum; when the published
    # outer .sha256 was transferred alongside it, verify that layer too.
    if [ "$LOCAL_ARCHIVE" -eq 1 ] && [ -f "$ARCHIVE_PATH.sha256" ]; then
      verify_sha256 "$ARCHIVE_PATH" "$ARCHIVE_PATH.sha256" "Bundle"
    fi
    BUNDLE_DIR="$TMP/bundle"
    mkdir -p "$BUNDLE_DIR"
    # Room for the payload taken out of the bundle and the program unpacked from it. The
    # downloaded bundle itself stays in the cache until the install has worked, so a failure from
    # here on never costs the download again.
    bundle_need_kb="$(unpack_need_kb "$(file_bytes "$ARCHIVE_PATH")" bundle)"
    require_free_kb "$bundle_need_kb"
    echo "Opening installer bundle ..."
    tar -xzf "$ARCHIVE_PATH" -C "$BUNDLE_DIR" \
      || extract_failed "Opening the installer bundle" "$bundle_need_kb" "$BUNDLE_DIR"
    PAYLOAD_PATH="$BUNDLE_DIR/$PAYLOAD_NAME"
    [ -f "$PAYLOAD_PATH" ] || fail "unexpected bundle layout: $PAYLOAD_NAME missing."
    [ -f "$PAYLOAD_PATH.sha256" ] || fail "unexpected bundle layout: $PAYLOAD_NAME.sha256 missing."
    # A downloaded bundle whose sealed payload does not verify is of no use to a re-run.
    DROP_CACHE_ON_FAIL=1
    verify_sha256 "$PAYLOAD_PATH" "$PAYLOAD_PATH.sha256" "Payload"
    DROP_CACHE_ON_FAIL=0
  else
    # Program archive (payload.tar.gz, or a pre-0.1.6 release archive). A local file needs an
    # adjacent checksum — its own, or the canonical asset checksum next to a renamed legacy
    # file; an online download was already verified against the published .sha256 above.
    if [ "$LOCAL_ARCHIVE" -eq 1 ]; then
      SHA_PATH="$ARCHIVE_PATH.sha256"
      if [ ! -f "$SHA_PATH" ] && [ "$ARCHIVE_NAME" != "$ASSET" ] && [ -f "$archive_dir/$ASSET.sha256" ]; then
        SHA_PATH="$archive_dir/$ASSET.sha256"
      fi
      [ -f "$SHA_PATH" ] || fail "offline checksum file not found: $SHA_PATH"
      verify_sha256 "$ARCHIVE_PATH" "$SHA_PATH" "Payload"
    fi
    PAYLOAD_PATH="$ARCHIVE_PATH"
  fi
fi

# --- Extract and validate in staging before touching the current install. The final same-filesystem
#    swap keeps the previous dirs in .old.$$ until the installed command runs successfully; any
#    move or launch failure restores them automatically. The data dir is never part of the swap. ---
# Room for the program tree: the payload's own uncompressed size where gzip can list it (the tar
# stream plus 10 % for per-file block overhead), else the usual ratio.
payload_tar_bytes="$(gzip_uncompressed_bytes "$PAYLOAD_PATH")"
if is_positive_integer "$payload_tar_bytes"; then
  tree_need_kb=$(( payload_tar_bytes / 1024 * 110 / 100 ))
else
  tree_need_kb="$(unpack_need_kb "$(file_bytes "$PAYLOAD_PATH")" program)"
fi
require_free_kb "$tree_need_kb"
echo "Extracting ..."
tar -xzf "$PAYLOAD_PATH" -C "$TMP" \
  || extract_failed "Extracting the program" "$tree_need_kb" "$TMP/penguin"
# Likewise the payload, once unpacked, when it is the copy taken out of the bundle (a sibling
# payload or a local program archive is the user's file).
[ -z "$BUNDLE_DIR" ] || rm -f "$PAYLOAD_PATH"
[ -d "$TMP/penguin" ] || fail "unexpected archive layout: top-level penguin/ missing."
MANIFEST_PATH="$TMP/penguin/package-manifest.json"
if [ -f "$MANIFEST_PATH" ]; then
  manifest_target="$(sed -n 's/.*"target"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$MANIFEST_PATH" | head -n 1)"
  [ -n "$manifest_target" ] || fail "package manifest is malformed: target missing."
  [ "$manifest_target" = "$TARGET" ] \
    || fail "package target mismatch: expected $TARGET, found $manifest_target."
elif [ "$LOCAL_ARCHIVE" -eq 1 ] && [ "$ARCHIVE_SHAPE" = "program" ] && [ "$ARCHIVE_NAME" != "$ASSET" ]; then
  fail "a renamed local archive must contain package-manifest.json; use the original filename for legacy packages."
fi
fi
STAGING="$INSTALL_DIR/.staging.$$"
OLD_DIR="$INSTALL_DIR/.old.$$"
rm -rf "$STAGING"
rm -rf "$OLD_DIR"
mkdir -p "$STAGING"
for d in bin lib web node; do
  if [ -e "$TMP/penguin/$d" ]; then
    mv "$TMP/penguin/$d" "$STAGING/$d"
  fi
done
[ -x "$STAGING/bin/penguin" ] || fail "unexpected archive layout: bin/penguin missing."

# The launcher resolves lib/, web/ and node/ relative to itself, so staging is a faithful
# preflight that catches macOS execution policy and runtime/package failures before replacement.
echo "Installing ..."
if candidate_version="$("$STAGING/bin/penguin" --version)"; then
  [ -n "$candidate_version" ] || fail "candidate PenguinHarness returned an empty version."
  if [ "$MANIFEST_MODE" -eq 1 ]; then
    cli_version_matches_host_pin "$candidate_version" "$MANIFEST_HOST_VERSION" \
      || fail "candidate PenguinHarness version ($candidate_version) does not match manifest host pin ($MANIFEST_HOST_VERSION)."
  fi
else
  candidate_status=$?
  fail "candidate PenguinHarness failed to run (exit status $candidate_status). See the error above."
fi

if [ "$MANIFEST_MODE" -eq 1 ]; then
  if [ -L "$STAGING/lib/dist" ] || { [ -e "$STAGING/lib/dist" ] && [ ! -d "$STAGING/lib/dist" ]; }; then
    fail "staged lib/dist must be a directory"
  fi
  STAGING_HAS_HELPER=0
  if [ -f "$STAGING/$CARRIED_IMAGE_MOD_REL" ] && [ ! -L "$STAGING/$CARRIED_IMAGE_MOD_REL" ]; then
    STAGING_HAS_HELPER=1
  elif [ -e "$STAGING/$CARRIED_IMAGE_MOD_REL" ] || [ -L "$STAGING/$CARRIED_IMAGE_MOD_REL" ]; then
    fail "staged $CARRIED_IMAGE_MOD_REL must be a regular file"
  fi
  if [ -e "$STAGING/lib/dist/hmr" ] || [ -L "$STAGING/lib/dist/hmr" ]; then
    [ "$STAGING_HAS_HELPER" -eq 1 ] \
      || fail "cannot verify Home lock or activate carried image without $CARRIED_IMAGE_MOD_REL"
    ACTIVATE_HOME=1
    # Pre-swap check rejects already-live or symlinked Homes before touching $INSTALL_DIR.
    # Because POSIX sh cannot hold server.owner across the directory swap without a lock daemon,
    # activate re-acquires server.owner exclusively after swap and rolls back $INSTALL_DIR if busy.
    run_carried_image_cli "$STAGING/node/bin/node" "$STAGING/$CARRIED_IMAGE_MOD_REL" \
      check "$TARGET_HOME" "$STAGING/lib/dist/hmr" \
      || fail "cannot activate carried image in Home $TARGET_HOME; existing installation and Home are unchanged."
  else
    # No carried store in this release: only allow onto a genuinely pristine empty Home and never
    # downgrade an existing carried installation (or strip carried-image.js from an existing install).
    if [ -e "$INSTALL_DIR/lib/dist/hmr" ] || [ -L "$INSTALL_DIR/lib/dist/hmr" ] \
      || [ -L "$INSTALL_DIR/lib/dist" ]; then
      fail "cannot replace an installation with a carried image using a release without lib/dist/hmr"
    fi
    if [ "$STAGING_HAS_HELPER" -eq 0 ] \
      && { [ -e "$INSTALL_DIR/$CARRIED_IMAGE_MOD_REL" ] || [ -L "$INSTALL_DIR/$CARRIED_IMAGE_MOD_REL" ]; }; then
      fail "cannot verify Home lock or activate carried image without $CARRIED_IMAGE_MOD_REL"
    fi
    is_pristine_empty_home "$TARGET_HOME" \
      || fail "cannot install a release without a carried image onto non-empty or unsafe Home $TARGET_HOME"
  fi
fi

mkdir -p "$OLD_DIR"
# The journal names each new directory before it moves in, so a run killed mid-swap can be
# rolled back exactly by the next one (recover_interrupted_swaps).
: > "$OLD_DIR/.swap-journal" || fail "cannot write in $INSTALL_DIR"
SWAP_ACTIVE=1
for d in bin lib web node; do
  if [ -e "$INSTALL_DIR/$d" ]; then
    if relocate_dir "$INSTALL_DIR/$d" "$OLD_DIR/$d"; then
      MOVED_OLD="$MOVED_OLD $d"
    else
      fail "could not move the existing $d directory aside (stop running penguin processes and retry); the previous installation will be restored."
    fi
  fi
done
for d in bin lib web node; do
  if [ -e "$STAGING/$d" ]; then
    printf '%s\n' "$d" >> "$OLD_DIR/.swap-journal" \
      || fail "could not record the swap in $INSTALL_DIR; the previous installation will be restored."
    if relocate_dir "$STAGING/$d" "$INSTALL_DIR/$d"; then
      MOVED_NEW="$MOVED_NEW $d"
    else
      fail "could not install the new $d directory; the previous installation will be restored."
    fi
  fi
done
[ -x "$INSTALL_DIR/bin/penguin" ] || fail "install incomplete: $INSTALL_DIR/bin/penguin missing."

# Verify again from the final path before deleting the backup. Keep stderr visible so platform
# policy, permission and runtime errors are not disguised as an "unknown" version.
if installed_version="$("$INSTALL_DIR/bin/penguin" --version)"; then
  [ -n "$installed_version" ] || fail "installed PenguinHarness returned an empty version."
  if [ "$MANIFEST_MODE" -eq 1 ]; then
    cli_version_matches_host_pin "$installed_version" "$MANIFEST_HOST_VERSION" \
      || fail "installed PenguinHarness version ($installed_version) does not match manifest host pin ($MANIFEST_HOST_VERSION); the previous installation will be restored."
  fi
else
  version_status=$?
  fail "installed PenguinHarness failed to run (exit status $version_status); the previous installation will be restored. See the error above."
fi

if [ "$ACTIVATE_HOME" -eq 1 ]; then
  # Couple Home activation to the existing swap journal before switching harness.json so a kill
  # or .committed write failure after activation is restart-verifiable via verify-committed.
  HOME_ACT_ID="$(new_activation_id)"
  printf 'activation=%s\nhome=%s\n' "$HOME_ACT_ID" "$TARGET_HOME" >> "$OLD_DIR/.swap-journal" \
    || fail "could not record Home activation in $INSTALL_DIR; the previous installation will be restored."
  HOME_ACTIVATING=1
  if run_carried_image_cli "$INSTALL_DIR/node/bin/node" "$INSTALL_DIR/$CARRIED_IMAGE_MOD_REL" \
    activate "$TARGET_HOME" "$INSTALL_DIR/lib/dist/hmr" "$OLD_DIR/.committed" "$HOME_ACT_ID"; then
    HOME_ACTIVATING=0
    SWAP_ACTIVE=0
  else
    act_decision=0
    resolve_home_swap_decision "$OLD_DIR" "$TARGET_HOME" "$HOME_ACT_ID" || act_decision=$?
    if [ "$act_decision" -eq 0 ]; then
      # Child died after harness.json atomically switched; install committed.
      HOME_ACTIVATING=0
      SWAP_ACTIVE=0
    elif [ "$act_decision" -eq 10 ]; then
      # Definite uncommitted (`rollback` already persisted in .swap-journal); fail triggers rollback.
      HOME_ACTIVATING=0
      fail "could not activate carried image in Home $TARGET_HOME; the previous installation will be restored."
    else
      # Indeterminate: keep journal & backup intact with zero mutation and fail.
      SWAP_ACTIVE=0
      OLD_DIR=""
      HOME_ACTIVATING=0
      fail "could not determine whether Home activation for $TARGET_HOME committed; backup and journal kept intact in $INSTALL_DIR."
    fi
  fi
fi

# Committed: from here a killed run leaves a complete, verified install, and the next run only
# deletes the backup.
[ -f "$OLD_DIR/.committed" ] || : > "$OLD_DIR/.committed" 2>/dev/null || :
SWAP_ACTIVE=0
[ -z "$MOVED_OLD" ] || echo "Removing the previous version ..."
if ! rm -rf "$OLD_DIR"; then
  echo "warning: could not remove the previous installation backup at $OLD_DIR; the next install removes it." >&2
fi
OLD_DIR=""
rm -rf "$STAGING"
STAGING=""
# A backup an earlier interrupted run left and recovery could not put back is superseded now.
for stale_old in "$INSTALL_DIR"/.old.*; do
  [ -d "$stale_old" ] || continue
  rm -rf "$stale_old" 2>/dev/null || :
done
# The download has done its job; keep it only when asked to (manifest mode keeps its content-addressed blob cache).
if [ "$MANIFEST_MODE" -eq 0 ] && [ "$LOCAL_ARCHIVE" -eq 0 ]; then
  if [ "$KEEP_DOWNLOAD" -eq 1 ]; then
    echo "Kept the download at $CACHED_ARCHIVE"
  else
    rm -rf "$CACHE_DIR"
    rmdir "$INSTALL_DIR/.cache" 2>/dev/null || :
  fi
fi

# --- Symlink into ~/.local/bin and check PATH only after the install is known to work.
#     --no-modify-path skips both: ~/.local/bin/penguin is one name, and a second
#     installation that took it would hand its program to whoever types `penguin`. ---
PATH_MISSING=0
PENGUIN_COMMAND="penguin"
if [ "$MODIFY_PATH" -eq 1 ]; then
  mkdir -p "$BIN_DIR"
  ln -sf "$INSTALL_DIR/bin/penguin" "$BIN_DIR/penguin"
  case ":$PATH:" in
    *":$BIN_DIR:"*) ;;
    *) PATH_MISSING=1 ;;
  esac
else
  PENGUIN_COMMAND="$INSTALL_DIR/bin/penguin"
fi

echo ""
echo "PenguinHarness $installed_version installed to $INSTALL_DIR"
if [ "$PATH_MISSING" -eq 1 ]; then
  echo ""
  echo "note: installation succeeded, but $BIN_DIR is not on your PATH. Add it to your shell profile:"
  case "${SHELL:-}" in
    */zsh) echo "  echo 'export PATH=\"\$HOME/.local/bin:\$PATH\"' >> ~/.zshrc && source ~/.zshrc" ;;
    */bash) echo "  echo 'export PATH=\"\$HOME/.local/bin:\$PATH\"' >> ~/.bashrc && source ~/.bashrc" ;;
    */fish) echo "  fish_add_path \$HOME/.local/bin" ;;
    *) echo "  export PATH=\"\$HOME/.local/bin:\$PATH\"" ;;
  esac
fi
echo ""
echo "Get started:"
echo "  $PENGUIN_COMMAND --help    # all commands"
echo "  $PENGUIN_COMMAND web       # start the Web UI at http://127.0.0.1:7364 (a first-login link is printed on first start)"
echo "  $PENGUIN_COMMAND server    # headless server (PORT / HOST to override)"

if [ "$START_SERVER" -eq 1 ]; then
  echo ""
  echo "Starting PenguinHarness server ..."
  trap - EXIT HUP INT TERM
  [ -z "$TMP" ] || rm -rf "$TMP"
  TMP=""
  if [ "$LOCK_KIND" = "flock" ]; then
    exec 9>&-
  elif [ "$LOCK_KIND" = "dir" ]; then
    rm -rf "$LOCK_DIR"
  fi
  LOCK_KIND=""
  exec "$INSTALL_DIR/bin/penguin" server
fi
