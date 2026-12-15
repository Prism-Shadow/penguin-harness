#!/bin/sh
# Hermetic installer tests with tiny fixtures: canonical bundle layout, offline install with no
# network, POSIX upgrade rollback, and the online download flow through a stubbed curl
# (checksum layers, no-fallback failures, pre-0.1.6 legacy archives from pinned versions), and
# re-runs after interruptions (resumed and reused downloads, stale directories, the install lock,
# a killed swap, a full disk).
set -eu

ROOT_DIR="$(CDPATH= cd "$(dirname "$0")/.." && pwd)"
WORK_DIR="$(mktemp -d)"
ARTIFACT_DIR="$WORK_DIR/artifacts"
PAYLOAD_DIR="$WORK_DIR/payloads"
STUB_BIN="$WORK_DIR/bin"
TEST_HOME="$WORK_DIR/home"
trap 'rm -rf "$WORK_DIR"' EXIT HUP INT TERM

fail_test() {
  echo "test failure: $1" >&2
  exit 1
}

# The auto-mode rule lives in three implementations that cannot import from each other: the two
# installers and the download page on penguin.ooo. Nothing but this check keeps their constants in
# step, so a threshold edited in one place fails here instead of shipping three different rules.
check_shared_constant() {
  csc_label="$1"
  csc_expected="$2"
  shift 2
  for csc_file in "$@"; do
    grep -qF "$csc_expected" "$ROOT_DIR/$csc_file" \
      || fail_test "$csc_file does not carry $csc_label as \"$csc_expected\""
  done
}

LANDING_RULE="packages/landing/src/lib/download-source.ts"
check_shared_constant "the GitHub minimum" "262144" install.sh install.ps1 "$LANDING_RULE"
# The same 1.5, written as an integer percent in install.sh because a POSIX shell has no floats.
check_shared_constant "the OSS switch ratio" "SPEED_PROBE_OSS_SWITCH_RATIO_PERCENT=150" install.sh
check_shared_constant "the OSS switch ratio" '$SpeedProbeOssSwitchRatio = 1.5' install.ps1
check_shared_constant "the OSS switch ratio" "SPEED_PROBE_OSS_SWITCH_RATIO = 1.5;" "$LANDING_RULE"

# --- The launchers the release packages ship verbatim (scripts/launchers/). They are the only
#     spelling of the payload layout, so moving where web/ or node/ sits fails here rather than
#     shipping a package whose `penguin` cannot find its own web assets. ---
LAUNCHER_SH="$ROOT_DIR/scripts/launchers/penguin"
LAUNCHER_CMD="$ROOT_DIR/scripts/launchers/penguin.cmd"
[ -x "$LAUNCHER_SH" ] || fail_test "scripts/launchers/penguin is missing or not executable"
for marker in 'PENGUIN_WEB_DIST:-$DIR/web' '$DIR/node/bin/node' '$DIR/lib/dist/penguin.js'; do
  grep -qF "$marker" "$LAUNCHER_SH" || fail_test "the POSIX launcher does not carry $marker"
done
sh -n "$LAUNCHER_SH" || fail_test "the POSIX launcher is not valid sh"
for marker in '%DIR%\web' '%DIR%\node\node.exe' '%DIR%\lib\dist\penguin.js'; do
  grep -qF "$marker" "$LAUNCHER_CMD" || fail_test "the Windows launcher does not carry $marker"
done
# .gitattributes keeps this one CRLF, the only form cmd.exe is fully reliable with.
grep -q "$(printf '\r')" "$LAUNCHER_CMD" || fail_test "the Windows launcher is not CRLF"
# No penguin.ps1: PowerShell would prefer it on PATH, and Restricted policy would then break
# the plain `penguin` command.
[ ! -e "$ROOT_DIR/scripts/launchers/penguin.ps1" ] \
  || fail_test "a penguin.ps1 launcher must not be shipped"

write_sha256() {
  file="$1"
  (cd "$(dirname "$file")" && sha256sum "$(basename "$file")" > "$(basename "$file").sha256")
}

make_posix_payload() {
  target="$1"
  output="$2"
  behavior="${3:-success}"
  payload="$WORK_DIR/payload-src"
  rm -rf "$payload"
  mkdir -p "$payload/penguin/bin" "$payload/penguin/lib" "$payload/penguin/web"
  if [ "$behavior" = "final-failure" ]; then
    {
      printf '%s\n' '#!/bin/sh'
      printf '%s\n' 'case "$0" in'
      printf '%s\n' '  */.staging.*/bin/penguin) echo fixture-new; exit 0 ;;'
      printf '%s\n' '  *) echo "fixture final-path failure" >&2; exit 42 ;;'
      printf '%s\n' 'esac'
    } > "$payload/penguin/bin/penguin"
  else
    {
      printf '%s\n' '#!/bin/sh'
      printf 'echo %s\n' "${4:-fixture-old}"
    } > "$payload/penguin/bin/penguin"
  fi
  chmod +x "$payload/penguin/bin/penguin"
  printf '%s\n' fixture > "$payload/penguin/lib/fixture.txt"
  mkdir -p "$payload/penguin/lib/vendor"
  printf '%s\n' vendored > "$payload/penguin/lib/vendor/data.txt"
  printf '%s\n' fixture > "$payload/penguin/web/index.html"
  printf '{"schemaVersion":1,"target":"%s"}\n' "$target" > "$payload/penguin/package-manifest.json"
  tar -czf "$output" -C "$payload" penguin
}

command -v sha256sum >/dev/null 2>&1 || fail_test "sha256sum is required"
command -v unzip >/dev/null 2>&1 || fail_test "unzip is required"
mkdir -p "$ARTIFACT_DIR" "$PAYLOAD_DIR" "$STUB_BIN" "$TEST_HOME"

case "$(uname -s):$(uname -m)" in
  Linux:x86_64) HOST_TARGET="linux-x64" ;;
  Linux:aarch64) HOST_TARGET="linux-arm64" ;;
  Darwin:x86_64) HOST_TARGET="darwin-x64" ;;
  Darwin:arm64) HOST_TARGET="darwin-arm64" ;;
  *) fail_test "unsupported fixture platform" ;;
esac
HOST_ASSET="penguin-$HOST_TARGET.tar.gz"

# --- Build fixture payloads and package them exactly like the release workflow. ---
for target in linux-x64 linux-arm64 darwin-x64 darwin-arm64 universal; do
  make_posix_payload "$target" "$PAYLOAD_DIR/$target.tar.gz"
done
windows_payload="$WORK_DIR/windows/penguin"
mkdir -p "$windows_payload/bin"
printf '%s\r\n' '@echo off' 'echo fixture-old' > "$windows_payload/bin/penguin.cmd"
printf '%s\n' '{"schemaVersion":1,"target":"win32-x64"}' > "$windows_payload/package-manifest.json"
(cd "$WORK_DIR/windows" && zip -qr "$PAYLOAD_DIR/win32-x64.zip" penguin)

sh "$ROOT_DIR/scripts/package-release-bundles.sh" "$PAYLOAD_DIR" "$ARTIFACT_DIR"

# Exercise the exact release-workflow stamping block against new, legacy, and inconsistent tag
# sources. The workflow must keep this logic inline because it checks out the requested tag, which
# may predate any helper script added to the repository.
STAMP_SCRIPT="$WORK_DIR/stamp-release-version.sh"
awk '
  /- name: Stamp release version/ && !found { found = 1; next }
  found && /run: \|/ { in_run = 1; next }
  in_run && /^      - name:/ { exit }
  in_run { sub(/^          /, ""); print }
' "$ROOT_DIR/.github/workflows/release.yml" > "$STAMP_SCRIPT"
sed -i 's/^TAG=.*/TAG="${TEST_RELEASE_TAG:?}"/' "$STAMP_SCRIPT"
grep -q 'SH_HAS_MARKER' "$STAMP_SCRIPT" \
  || fail_test "release workflow stamping block could not be extracted"

# Mirrors the three stamped constants of packages/core/src/index.ts. `make_stamp_case legacy`
# drops BUILD_COMMIT, standing in for a tag cut before that constant existed.
make_stamp_case() {
  case_dir="$1"
  mkdir -p "$case_dir/packages/core/src"
  printf '%s\n' \
    'export const VERSION = "0.0.0";' \
    'export const BUILD_DATE: string | null = null;' \
    > "$case_dir/packages/core/src/index.ts"
  [ "${2:-}" = legacy ] || printf '%s\n' 'export const BUILD_COMMIT: string | null = null;' \
    >> "$case_dir/packages/core/src/index.ts"
}

# GITHUB_SHA is exported to every step of a real Actions run, so each case below pins it
# rather than inheriting whatever the host happens to have set.
STAMP_SHA=0123456789abcdef0123456789abcdef01234567

STAMP_NEW_DIR="$WORK_DIR/stamp-new"
make_stamp_case "$STAMP_NEW_DIR"
printf '%s\n' 'EMBEDDED_RELEASE_VERSION="__PENGUIN_RELEASE_VERSION__"' \
  > "$STAMP_NEW_DIR/install.sh"
printf '%s\n' '$EmbeddedReleaseVersion = "__PENGUIN_RELEASE_VERSION__"' \
  > "$STAMP_NEW_DIR/install.ps1"
(cd "$STAMP_NEW_DIR" && TEST_RELEASE_TAG=v9.8.7 GITHUB_SHA="$STAMP_SHA" sh -e "$STAMP_SCRIPT")
grep -Fq 'EMBEDDED_RELEASE_VERSION="v9.8.7"' "$STAMP_NEW_DIR/install.sh" \
  || fail_test "release workflow did not stamp the POSIX installer"
grep -Fq '$EmbeddedReleaseVersion = "v9.8.7"' "$STAMP_NEW_DIR/install.ps1" \
  || fail_test "release workflow did not stamp the PowerShell installer"
grep -Fq 'export const VERSION = "9.8.7";' "$STAMP_NEW_DIR/packages/core/src/index.ts" \
  || fail_test "release workflow did not stamp core's VERSION"
grep -Eq 'export const BUILD_DATE: string \| null = "[0-9]{4}-[0-9]{2}-[0-9]{2}";' \
  "$STAMP_NEW_DIR/packages/core/src/index.ts" \
  || fail_test "release workflow did not stamp core's BUILD_DATE"
grep -Fq "export const BUILD_COMMIT: string | null = \"$STAMP_SHA\";" \
  "$STAMP_NEW_DIR/packages/core/src/index.ts" \
  || fail_test "release workflow did not stamp core's BUILD_COMMIT"

# Given a manual run dispatched from a different branch, the checked-out tag's
# commit must be stamped even when GitHub supplies the dispatch branch's SHA.
(
  cd "$STAMP_NEW_DIR"
  git init -q
  git add .
  git -c user.name='Installer test' -c user.email='installer@example.invalid' \
    -c core.hooksPath=/dev/null commit -qm fixture --no-gpg-sign
  git rev-parse HEAD > "$WORK_DIR/checkout-sha"
  TEST_RELEASE_TAG=v9.8.7 GITHUB_SHA="$STAMP_SHA" sh -e "$STAMP_SCRIPT"
)
CHECKOUT_SHA="$(cat "$WORK_DIR/checkout-sha")"
grep -Fq "export const BUILD_COMMIT: string | null = \"$CHECKOUT_SHA\";" \
  "$STAMP_NEW_DIR/packages/core/src/index.ts" \
  || fail_test "manual release stamped the dispatch branch instead of the checked-out tag"

# Without GITHUB_SHA (a replay outside Actions) the commit stays null and the rest still stamps.
STAMP_NOSHA_DIR="$WORK_DIR/stamp-no-sha"
make_stamp_case "$STAMP_NOSHA_DIR"
printf '%s\n' 'EMBEDDED_RELEASE_VERSION="__PENGUIN_RELEASE_VERSION__"' \
  > "$STAMP_NOSHA_DIR/install.sh"
printf '%s\n' '$EmbeddedReleaseVersion = "__PENGUIN_RELEASE_VERSION__"' \
  > "$STAMP_NOSHA_DIR/install.ps1"
(cd "$STAMP_NOSHA_DIR" && TEST_RELEASE_TAG=v9.8.7 GITHUB_SHA= sh -e "$STAMP_SCRIPT") \
  > "$WORK_DIR/stamp-no-sha.output"
grep -Fq 'GITHUB_SHA is unset' "$WORK_DIR/stamp-no-sha.output" \
  || fail_test "release workflow did not report the unstamped commit"
grep -Fq 'export const BUILD_COMMIT: string | null = null;' \
  "$STAMP_NOSHA_DIR/packages/core/src/index.ts" \
  || fail_test "release workflow stamped a commit without GITHUB_SHA"
grep -Fq 'export const VERSION = "9.8.7";' "$STAMP_NOSHA_DIR/packages/core/src/index.ts" \
  || fail_test "release workflow skipped the version stamp when GITHUB_SHA was unset"

# A tag predating the BUILD_COMMIT constant must still rebuild.
STAMP_NOCONST_DIR="$WORK_DIR/stamp-no-commit-const"
make_stamp_case "$STAMP_NOCONST_DIR" legacy
printf '%s\n' 'EMBEDDED_RELEASE_VERSION="__PENGUIN_RELEASE_VERSION__"' \
  > "$STAMP_NOCONST_DIR/install.sh"
printf '%s\n' '$EmbeddedReleaseVersion = "__PENGUIN_RELEASE_VERSION__"' \
  > "$STAMP_NOCONST_DIR/install.ps1"
(cd "$STAMP_NOCONST_DIR" && TEST_RELEASE_TAG=v9.8.7 GITHUB_SHA="$STAMP_SHA" sh -e "$STAMP_SCRIPT") \
  > "$WORK_DIR/stamp-no-commit-const.output"
grep -Fq 'Legacy tag without a BUILD_COMMIT constant' "$WORK_DIR/stamp-no-commit-const.output" \
  || fail_test "release workflow did not use the legacy path for a missing BUILD_COMMIT"
grep -Fq 'export const VERSION = "9.8.7";' "$STAMP_NOCONST_DIR/packages/core/src/index.ts" \
  || fail_test "release workflow failed to stamp a tag without BUILD_COMMIT"

STAMP_LEGACY_DIR="$WORK_DIR/stamp-legacy"
make_stamp_case "$STAMP_LEGACY_DIR"
printf '%s\n' 'legacy POSIX installer' > "$STAMP_LEGACY_DIR/install.sh"
printf '%s\n' 'legacy PowerShell installer' > "$STAMP_LEGACY_DIR/install.ps1"
(cd "$STAMP_LEGACY_DIR" && TEST_RELEASE_TAG=v9.8.7 GITHUB_SHA="$STAMP_SHA" sh -e "$STAMP_SCRIPT") \
  > "$WORK_DIR/stamp-legacy.output"
grep -Fq 'leaving installers unstamped' "$WORK_DIR/stamp-legacy.output" \
  || fail_test "release workflow did not use the legacy installer path"
grep -Fq 'legacy POSIX installer' "$STAMP_LEGACY_DIR/install.sh" \
  || fail_test "release workflow changed the legacy POSIX installer"
grep -Fq 'legacy PowerShell installer' "$STAMP_LEGACY_DIR/install.ps1" \
  || fail_test "release workflow changed the legacy PowerShell installer"

for inconsistent_side in posix powershell; do
  STAMP_INCONSISTENT_DIR="$WORK_DIR/stamp-inconsistent-$inconsistent_side"
  make_stamp_case "$STAMP_INCONSISTENT_DIR"
  printf '%s\n' 'legacy POSIX installer' > "$STAMP_INCONSISTENT_DIR/install.sh"
  printf '%s\n' 'legacy PowerShell installer' > "$STAMP_INCONSISTENT_DIR/install.ps1"
  if [ "$inconsistent_side" = posix ]; then
    printf '%s\n' 'EMBEDDED_RELEASE_VERSION="__PENGUIN_RELEASE_VERSION__"' \
      > "$STAMP_INCONSISTENT_DIR/install.sh"
  else
    printf '%s\n' '$EmbeddedReleaseVersion = "__PENGUIN_RELEASE_VERSION__"' \
      > "$STAMP_INCONSISTENT_DIR/install.ps1"
  fi
  if (cd "$STAMP_INCONSISTENT_DIR" && TEST_RELEASE_TAG=v9.8.7 GITHUB_SHA="$STAMP_SHA" \
    sh -e "$STAMP_SCRIPT") > /dev/null 2>&1; then
    fail_test "release workflow accepted inconsistent $inconsistent_side installer markers"
  fi
done

# Current core layout: VERSION, BUILD_DATE and BUILD_COMMIT live in internal/version.ts and
# index.ts only re-exports them (would fail if stamping still targeted index.ts directly).
STAMP_LEAF_DIR="$WORK_DIR/stamp-version-leaf"
mkdir -p "$STAMP_LEAF_DIR/packages/core/src/internal"
printf '%s\n' \
  'export const VERSION = "0.0.0";' \
  'export const BUILD_DATE: string | null = null;' \
  'export const BUILD_COMMIT: string | null = null;' \
  > "$STAMP_LEAF_DIR/packages/core/src/internal/version.ts"
printf '%s\n' \
  'import { BUILD_COMMIT, BUILD_DATE, VERSION } from "./internal/version.js";' \
  'export { BUILD_COMMIT, BUILD_DATE, VERSION };' \
  > "$STAMP_LEAF_DIR/packages/core/src/index.ts"
printf '%s\n' 'EMBEDDED_RELEASE_VERSION="__PENGUIN_RELEASE_VERSION__"' \
  > "$STAMP_LEAF_DIR/install.sh"
printf '%s\n' '$EmbeddedReleaseVersion = "__PENGUIN_RELEASE_VERSION__"' \
  > "$STAMP_LEAF_DIR/install.ps1"
(cd "$STAMP_LEAF_DIR" && TEST_RELEASE_TAG=v9.8.7 GITHUB_SHA="$STAMP_SHA" sh -e "$STAMP_SCRIPT")
grep -Fq 'export const VERSION = "9.8.7";' "$STAMP_LEAF_DIR/packages/core/src/internal/version.ts" \
  || fail_test "release workflow did not stamp internal/version.ts VERSION"
grep -Eq 'export const BUILD_DATE: string \| null = "[0-9]{4}-[0-9]{2}-[0-9]{2}";' \
  "$STAMP_LEAF_DIR/packages/core/src/internal/version.ts" \
  || fail_test "release workflow did not stamp internal/version.ts BUILD_DATE"
grep -Fq "export const BUILD_COMMIT: string | null = \"$STAMP_SHA\";" \
  "$STAMP_LEAF_DIR/packages/core/src/internal/version.ts" \
  || fail_test "release workflow did not stamp internal/version.ts BUILD_COMMIT"
grep -Fq 'export { BUILD_COMMIT, BUILD_DATE, VERSION };' "$STAMP_LEAF_DIR/packages/core/src/index.ts" \
  || fail_test "release workflow modified index.ts re-export when stamping internal/version.ts"

# Historical layout where internal/version.ts already exists without the constants must still
# resolve and stamp packages/core/src/index.ts by definition, not file existence.
STAMP_HELPER_LEAF_DIR="$WORK_DIR/stamp-helper-leaf"
make_stamp_case "$STAMP_HELPER_LEAF_DIR"
mkdir -p "$STAMP_HELPER_LEAF_DIR/packages/core/src/internal"
printf '%s\n' 'export function normalizeVersion(tag: string): string { return tag; }' \
  > "$STAMP_HELPER_LEAF_DIR/packages/core/src/internal/version.ts"
printf '%s\n' 'EMBEDDED_RELEASE_VERSION="__PENGUIN_RELEASE_VERSION__"' \
  > "$STAMP_HELPER_LEAF_DIR/install.sh"
printf '%s\n' '$EmbeddedReleaseVersion = "__PENGUIN_RELEASE_VERSION__"' \
  > "$STAMP_HELPER_LEAF_DIR/install.ps1"
(cd "$STAMP_HELPER_LEAF_DIR" && TEST_RELEASE_TAG=v9.8.7 GITHUB_SHA="$STAMP_SHA" sh -e "$STAMP_SCRIPT")
grep -Fq 'export const VERSION = "9.8.7";' "$STAMP_HELPER_LEAF_DIR/packages/core/src/index.ts" \
  || fail_test "release workflow failed to stamp index.ts when internal/version.ts lacks constants"
grep -Fq "export const BUILD_COMMIT: string | null = \"$STAMP_SHA\";" \
  "$STAMP_HELPER_LEAF_DIR/packages/core/src/index.ts" \
  || fail_test "release workflow failed to stamp index.ts BUILD_COMMIT with helper-only internal/version.ts"

# Fail closed when constants are duplicated across both files or split between them.
STAMP_DUP_DIR="$WORK_DIR/stamp-duplicate-version"
make_stamp_case "$STAMP_DUP_DIR"
mkdir -p "$STAMP_DUP_DIR/packages/core/src/internal"
cp "$STAMP_DUP_DIR/packages/core/src/index.ts" "$STAMP_DUP_DIR/packages/core/src/internal/version.ts"
printf '%s\n' 'EMBEDDED_RELEASE_VERSION="__PENGUIN_RELEASE_VERSION__"' > "$STAMP_DUP_DIR/install.sh"
printf '%s\n' '$EmbeddedReleaseVersion = "__PENGUIN_RELEASE_VERSION__"' > "$STAMP_DUP_DIR/install.ps1"
if (cd "$STAMP_DUP_DIR" && TEST_RELEASE_TAG=v9.8.7 GITHUB_SHA="$STAMP_SHA" \
  sh -e "$STAMP_SCRIPT") > /dev/null 2>&1; then
  fail_test "release workflow accepted duplicate VERSION definitions across core files"
fi

STAMP_SPLIT_DIR="$WORK_DIR/stamp-split-constants"
mkdir -p "$STAMP_SPLIT_DIR/packages/core/src/internal"
printf '%s\n' 'export const VERSION = "0.0.0";' 'export const BUILD_DATE: string | null = null;' \
  > "$STAMP_SPLIT_DIR/packages/core/src/internal/version.ts"
printf '%s\n' 'export const BUILD_COMMIT: string | null = null;' \
  > "$STAMP_SPLIT_DIR/packages/core/src/index.ts"
printf '%s\n' 'EMBEDDED_RELEASE_VERSION="__PENGUIN_RELEASE_VERSION__"' > "$STAMP_SPLIT_DIR/install.sh"
printf '%s\n' '$EmbeddedReleaseVersion = "__PENGUIN_RELEASE_VERSION__"' > "$STAMP_SPLIT_DIR/install.ps1"
if (cd "$STAMP_SPLIT_DIR" && TEST_RELEASE_TAG=v9.8.7 GITHUB_SHA="$STAMP_SHA" \
  sh -e "$STAMP_SCRIPT") > /dev/null 2>&1; then
  fail_test "release workflow accepted build metadata constants split across core files"
fi

# Model the release workflow's installer stamping without changing the source installer.
STAMPED_INSTALLER="$WORK_DIR/install-v0.0.0-test.sh"
grep -q 'EMBEDDED_RELEASE_VERSION="__PENGUIN_RELEASE_VERSION__"' "$ROOT_DIR/install.sh" \
  || fail_test "POSIX installer release-version token is missing"
sed 's/__PENGUIN_RELEASE_VERSION__/v0.0.0-test/' "$ROOT_DIR/install.sh" > "$STAMPED_INSTALLER"
chmod +x "$STAMPED_INSTALLER"

# --- Canonical layout: flat bundles, exact member set, byte-identical installers, both
#     checksum layers valid. ---
for target in linux-x64 linux-arm64 darwin-x64 darwin-arm64 universal; do
  bundle="$ARTIFACT_DIR/penguin-$target.tar.gz"
  [ -f "$bundle" ] || fail_test "missing $(basename "$bundle")"
  (cd "$ARTIFACT_DIR" && sha256sum -c "$(basename "$bundle").sha256" >/dev/null) \
    || fail_test "outer checksum failed for $(basename "$bundle")"
  members="$(tar -tzf "$bundle" | sed 's#^\./##' | sed '/^$/d' | LC_ALL=C sort)"
  expected="$(printf '%s\n' install.sh payload.tar.gz payload.tar.gz.sha256 | LC_ALL=C sort)"
  [ "$members" = "$expected" ] || fail_test "$(basename "$bundle") has an unexpected layout"
  extracted="$WORK_DIR/layout-$target"
  mkdir -p "$extracted"
  tar -xzf "$bundle" -C "$extracted"
  [ -x "$extracted/install.sh" ] || fail_test "$(basename "$bundle") installer is not executable"
  cmp -s "$ROOT_DIR/install.sh" "$extracted/install.sh" \
    || fail_test "$(basename "$bundle") installer differs from the repository installer"
  (cd "$extracted" && sha256sum -c payload.tar.gz.sha256 >/dev/null) \
    || fail_test "$(basename "$bundle") payload checksum failed"
  cmp -s "$PAYLOAD_DIR/$target.tar.gz" "$extracted/payload.tar.gz" \
    || fail_test "$(basename "$bundle") payload differs from its input"
done

windows_bundle="$ARTIFACT_DIR/penguin-win32-x64.zip"
[ -f "$windows_bundle" ] || fail_test "missing penguin-win32-x64.zip"
(cd "$ARTIFACT_DIR" && sha256sum -c penguin-win32-x64.zip.sha256 >/dev/null) \
  || fail_test "outer checksum failed for penguin-win32-x64.zip"
members="$(unzip -Z1 "$windows_bundle" | LC_ALL=C sort)"
expected="$(printf '%s\n' install.cmd install.ps1 payload.zip payload.zip.sha256 | LC_ALL=C sort)"
[ "$members" = "$expected" ] || fail_test "penguin-win32-x64.zip has an unexpected layout"
extracted="$WORK_DIR/layout-win32-x64"
mkdir -p "$extracted"
(cd "$extracted" && unzip -q "$windows_bundle")
cmp -s "$ROOT_DIR/install.ps1" "$extracted/install.ps1" \
  || fail_test "Windows bundle installer differs from the repository installer"
cmp -s "$ROOT_DIR/install.cmd" "$extracted/install.cmd" \
  || fail_test "Windows bundle install.cmd differs from the repository entry point"
(cd "$extracted" && sha256sum -c payload.zip.sha256 >/dev/null) \
  || fail_test "Windows bundle payload checksum failed"
cmp -s "$PAYLOAD_DIR/win32-x64.zip" "$extracted/payload.zip" \
  || fail_test "Windows bundle payload differs from its input"

# --- Offline install: extract the bundle once and run its installer, with a curl that always
#     fails first on PATH — the offline path must never touch the network. ---
cat > "$STUB_BIN/curl" <<'EOF'
#!/bin/sh
echo "unexpected network access: curl $*" >&2
exit 7
EOF
chmod +x "$STUB_BIN/curl"

OFFLINE_DIR="$WORK_DIR/offline"
OFFLINE_INSTALL="$WORK_DIR/offline-install"
mkdir -p "$OFFLINE_DIR"
tar -xzf "$ARTIFACT_DIR/$HOST_ASSET" -C "$OFFLINE_DIR"
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$OFFLINE_INSTALL" PATH="$STUB_BIN:$PATH" \
  sh "$OFFLINE_DIR/install.sh" >/dev/null \
  || fail_test "offline install from the extracted bundle failed"
[ "$("$OFFLINE_INSTALL/bin/penguin" --version)" = "fixture-old" ] \
  || fail_test "offline install did not produce a working command"

# A second installation beside the first leaves `penguin` with the first: with
# --no-modify-path the ~/.local/bin symlink is not repointed.
SECOND_INSTALL="$WORK_DIR/offline-second-install"
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$SECOND_INSTALL" PATH="$STUB_BIN:$PATH" \
  sh "$OFFLINE_DIR/install.sh" --no-modify-path >/dev/null \
  || fail_test "second install with --no-modify-path failed"
[ "$("$SECOND_INSTALL/bin/penguin" --version)" = "fixture-old" ] \
  || fail_test "second install did not produce a working command"
[ "$(readlink "$TEST_HOME/.local/bin/penguin")" = "$OFFLINE_INSTALL/bin/penguin" ] \
  || fail_test "--no-modify-path repointed the penguin symlink at the second installation"
# The same flag arrives through `sh -s --`, which is how a machine install passes it.
THIRD_INSTALL="$WORK_DIR/offline-third-install"
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$THIRD_INSTALL" PENGUIN_ARCHIVE="$ARTIFACT_DIR/$HOST_ASSET" \
  PATH="$STUB_BIN:$PATH" sh -s -- --no-modify-path < "$OFFLINE_DIR/install.sh" >/dev/null \
  || fail_test "install over stdin with --no-modify-path failed"
[ "$(readlink "$TEST_HOME/.local/bin/penguin")" = "$OFFLINE_INSTALL/bin/penguin" ] \
  || fail_test "--no-modify-path over stdin repointed the penguin symlink"

# The stamped installer inside a released bundle must still prefer its sibling payload and
# never resolve metadata or download an online asset.
STAMPED_OFFLINE_DIR="$WORK_DIR/offline-stamped"
STAMPED_OFFLINE_INSTALL="$WORK_DIR/offline-stamped-install"
mkdir -p "$STAMPED_OFFLINE_DIR"
cp "$STAMPED_INSTALLER" "$STAMPED_OFFLINE_DIR/install.sh"
cp "$OFFLINE_DIR/payload.tar.gz" "$OFFLINE_DIR/payload.tar.gz.sha256" "$STAMPED_OFFLINE_DIR/"
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$STAMPED_OFFLINE_INSTALL" PATH="$STUB_BIN:$PATH" \
  sh "$STAMPED_OFFLINE_DIR/install.sh" >/dev/null \
  || fail_test "stamped offline installer unexpectedly touched the network"

# A corrupted extracted payload must be rejected by the sealed checksum.
CORRUPT_DIR="$WORK_DIR/offline-corrupt"
mkdir -p "$CORRUPT_DIR"
tar -xzf "$ARTIFACT_DIR/$HOST_ASSET" -C "$CORRUPT_DIR"
printf 'corruption' >> "$CORRUPT_DIR/payload.tar.gz"
set +e
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$WORK_DIR/offline-corrupt-install" PATH="$STUB_BIN:$PATH" \
  sh "$CORRUPT_DIR/install.sh" >/dev/null 2>&1
status=$?
set -e
[ "$status" -ne 0 ] || fail_test "corrupted offline payload was not rejected"
[ ! -e "$WORK_DIR/offline-corrupt-install" ] \
  || fail_test "a failed first install left its install directory behind"

# --- Local archives: the canonical bundle and a bare payload both install; a failing upgrade
#     rolls back to the previous installation. ---
LOCAL_INSTALL="$TEST_HOME/.penguin"
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$LOCAL_INSTALL" \
  sh "$ROOT_DIR/install.sh" --archive "$ARTIFACT_DIR/$HOST_ASSET" >/dev/null \
  || fail_test "--archive with the canonical bundle failed"

payload_archive="$WORK_DIR/payload.tar.gz"
cp "$PAYLOAD_DIR/$HOST_TARGET.tar.gz" "$payload_archive"
write_sha256 "$payload_archive"
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$LOCAL_INSTALL" \
  sh "$ROOT_DIR/install.sh" --archive "$payload_archive" >/dev/null \
  || fail_test "--archive with a bare payload failed"

failure_archive="$WORK_DIR/final-failure.tar.gz"
make_posix_payload "$HOST_TARGET" "$failure_archive" final-failure
write_sha256 "$failure_archive"
set +e
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$LOCAL_INSTALL" \
  sh "$ROOT_DIR/install.sh" --archive "$failure_archive" >/dev/null 2>&1
status=$?
set -e
[ "$status" -ne 0 ] || fail_test "failing POSIX upgrade unexpectedly succeeded"
[ "$("$LOCAL_INSTALL/bin/penguin" --version)" = "fixture-old" ] \
  || fail_test "previous POSIX installation was not restored"

# --- Progress and footprint. Every slow step names itself before it starts, so the installer
#     never sits silent after a checksum line; the working files live inside the install home
#     (an unusable TMPDIR changes nothing: on a tmpfs /tmp they would be RAM); the user's local
#     archive is left in place; and no working directory survives the run. ---
PROGRESS_INSTALL="$WORK_DIR/progress-install"
progress_lines() {
  grep -E '(\.\.\.|checksum OK\.)$' "$1" | sed 1d
}
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$PROGRESS_INSTALL" TMPDIR="$WORK_DIR/no-such-tmp" \
  sh "$ROOT_DIR/install.sh" --archive "$ARTIFACT_DIR/$HOST_ASSET" --no-modify-path \
  > "$WORK_DIR/progress-fresh.output" \
  || fail_test "install with an unusable TMPDIR failed"
expected="$(printf '%s\n' "Bundle checksum OK." "Opening installer bundle ..." "Payload checksum OK." \
  "Extracting ..." "Installing ...")"
[ "$(progress_lines "$WORK_DIR/progress-fresh.output")" = "$expected" ] \
  || fail_test "a fresh install did not report its steps in order"
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$PROGRESS_INSTALL" TMPDIR="$WORK_DIR/no-such-tmp" \
  sh "$ROOT_DIR/install.sh" --archive "$ARTIFACT_DIR/$HOST_ASSET" --no-modify-path \
  > "$WORK_DIR/progress-upgrade.output" \
  || fail_test "an upgrade with an unusable TMPDIR failed"
expected="$(printf '%s\n' "$expected" "Removing the previous version ...")"
[ "$(progress_lines "$WORK_DIR/progress-upgrade.output")" = "$expected" ] \
  || fail_test "an upgrade did not report removing the previous version"
[ -f "$ARTIFACT_DIR/$HOST_ASSET" ] || fail_test "the installer removed the user's local archive"
[ -z "$(ls -A "$PROGRESS_INSTALL" | grep -E '^\.(install|old|staging)\.|^\.cache$' || :)" ] \
  || fail_test "the installer left working directories in the install home"

# --- Pinned-directory upgrade: emulate a filesystem that refuses to rename in-use directories
#     (overlayfs reports EBUSY when `penguin update` replaces the very lib/ its own process runs
#     from). mv/rmdir stubs refuse directory renames that touch the installed lib, forcing
#     relocate_dir through its per-entry and copy fallbacks and the husk-reuse path. ---
PINNED_LIB="$LOCAL_INSTALL/lib"
export PINNED_LIB
cat > "$STUB_BIN/mv" <<'EOF'
#!/bin/sh
if [ -d "$1" ]; then
  case "$1" in
    "$PINNED_LIB" | "$PINNED_LIB"/*)
      echo "mv: cannot move '$1': Device or resource busy" >&2
      exit 1
      ;;
  esac
fi
exec /bin/mv "$@"
EOF
cat > "$STUB_BIN/rmdir" <<'EOF'
#!/bin/sh
case "$1" in
  "$PINNED_LIB")
    echo "rmdir: failed to remove '$1': Device or resource busy" >&2
    exit 1
    ;;
esac
exec /bin/rmdir "$@"
EOF
chmod +x "$STUB_BIN/mv" "$STUB_BIN/rmdir"

pinned_archive="$WORK_DIR/pinned-upgrade.tar.gz"
make_posix_payload "$HOST_TARGET" "$pinned_archive" success fixture-upgraded
write_sha256 "$pinned_archive"
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$LOCAL_INSTALL" PATH="$STUB_BIN:$PATH" \
  sh "$ROOT_DIR/install.sh" --archive "$pinned_archive" >/dev/null \
  || fail_test "upgrade with a pinned lib directory failed"
rm -f "$STUB_BIN/mv" "$STUB_BIN/rmdir"
[ "$("$LOCAL_INSTALL/bin/penguin" --version)" = "fixture-upgraded" ] \
  || fail_test "pinned-lib upgrade did not install the new version"
[ -f "$LOCAL_INSTALL/lib/vendor/data.txt" ] \
  || fail_test "pinned-lib upgrade lost the copied lib subdirectory"
[ -z "$(ls -A "$LOCAL_INSTALL" | grep -E '^\.(old|staging)\.' || :)" ] \
  || fail_test "pinned-lib upgrade left staging or backup directories behind"

# --- Online flow through a stubbed curl. The canonical bundle is served for current releases;
#     MODE=legacy serves a pre-0.1.6 program archive, which must still install from a pinned
#     version. Checksum failures and download failures must fail without any fallback. ---
LEGACY_ARCHIVE="$WORK_DIR/legacy.tar.gz"
make_posix_payload "$HOST_TARGET" "$LEGACY_ARCHIVE"
write_sha256 "$LEGACY_ARCHIVE"

BAD_DIR="$WORK_DIR/bad-bundle"
mkdir -p "$BAD_DIR"
tar -xzf "$ARTIFACT_DIR/$HOST_ASSET" -C "$BAD_DIR"
printf '%064d  payload.tar.gz\n' 0 > "$BAD_DIR/payload.tar.gz.sha256"
BAD_BUNDLE="$WORK_DIR/bad-bundle.tar.gz"
tar -czf "$BAD_BUNDLE" -C "$BAD_DIR" .
write_sha256 "$BAD_BUNDLE"

PROBE64="$WORK_DIR/probe-64k.bin"
PROBE1M="$WORK_DIR/probe-1m.bin"
dd if=/dev/zero of="$PROBE64" bs=65536 count=1 2>/dev/null
dd if=/dev/zero of="$PROBE1M" bs=1048576 count=1 2>/dev/null
PROBE64_HASH="$(sha256sum "$PROBE64" | awk '{ print $1 }')"
PROBE1M_HASH="$(sha256sum "$PROBE1M" | awk '{ print $1 }')"
HOST_ASSET_HASH="$(sha256sum "$ARTIFACT_DIR/$HOST_ASSET" | awk '{ print $1 }')"
# The bundle size the fixture's release manifest states. Not named like the installer's own
# SPEED_PROBE_ASSET_SIZE: the stub reads it from the environment the installer passes down.
FIXTURE_MANIFEST_ASSET_SIZE=104857600

cat > "$STUB_BIN/curl" <<'EOF'
#!/bin/sh
set -eu
output=""
url=""
writeout=""
resume=0
while [ $# -gt 0 ]; do
  case "$1" in
    -o) output="$2"; shift 2 ;;
    -C) resume=1; shift 2 ;;
    -w | --write-out) writeout="$2"; shift 2 ;;
    -H | --header | --connect-timeout | --max-time | --speed-limit | --speed-time) shift 2 ;;
    -*) shift ;;
    *) url="$1"; shift ;;
  esac
done
printf '%s\n' "$url" >> "$REQUEST_LOG"
base="${url##*/}"
# Serves a file the way a server honouring Range does: with `-C -` and a partial output file, only
# the bytes past its end are appended (and the offset is logged); a range at or past the end is a
# 416, which curl -f reports as 22.
serve() {
  if [ "$resume" -eq 1 ] && [ -s "$output" ]; then
    offset="$(wc -c < "$output" | tr -d ' ')"
    printf 'range %s %s\n' "$offset" "$url" >> "$REQUEST_LOG.ranges"
    [ "$offset" -lt "$(wc -c < "$1" | tr -d ' ')" ] || exit 22
    tail -c +"$((offset + 1))" "$1" >> "$output"
  else
    cp "$1" "$output"
  fi
}
case "$MODE:$url" in
  primary-network:https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/*) exit 7 ;;
  forced-oss-payload:https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/*/penguin-*) exit 7 ;;
esac
case "$MODE:$base" in
  forwarder-auto-github:latest.json) exit 7 ;;
  forwarder-invalid-metadata:latest.json)
    printf '%s\n' '{"schemaVersion":1,"tag":"../invalid","releaseBaseUrl":"https://example.invalid"}' > "$output"
    ;;
  canonical:latest.json | outer-sha-mismatch:latest.json | inner-sha-mismatch:latest.json | forwarder-oss:latest.json | forced-oss-payload:latest.json)
    printf '%s\n' '{"schemaVersion":1,"tag":"v0.0.0-test","releaseBaseUrl":"https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.0.0-test"}' > "$output"
    ;;
  speed-probe-missing-manifest:release-download-manifest.tsv) exit 22 ;;
  speed-probe-*:release-download-manifest.tsv)
    {
      printf 'penguin-release-download-manifest\t1\tv0.0.0-test\n'
      printf 'probe\tsmall\tprobe-64k.bin\t65536\t%s\n' "$PROBE64_HASH"
      printf 'probe\tlarge\tprobe-1m.bin\t1048576\t%s\n' "$PROBE1M_HASH"
      printf 'asset\t%s\t%s\t%s\n' "$HOST_ASSET" "$FIXTURE_MANIFEST_ASSET_SIZE" "$HOST_ASSET_HASH"
    } > "$output"
    ;;
  speed-probe-*:probe-64k.bin) cp "$PROBE64" "$output" ;;
  speed-probe-*:probe-1m.bin) cp "$PROBE1M" "$output" ;;
  forwarder-oss:install.sh | forced-oss-payload:install.sh | forwarder-auto-github:install.sh | forwarder-invalid-metadata:install.sh | canonical:install.sh | speed-probe-*:install.sh) cp "$ROOT_DIR/install.sh" "$output" ;;
  404:penguin-*) exit 22 ;;
  network:penguin-*) exit 7 ;;
  outer-sha-mismatch:penguin-*.sha256) printf '%064d  %s\n' 0 "${base%.sha256}" > "$output" ;;
  outer-sha-mismatch:penguin-*) cp "$ARTIFACT_DIR/$base" "$output" ;;
  inner-sha-mismatch:penguin-*.sha256) cp "$BAD_BUNDLE.sha256" "$output" ;;
  inner-sha-mismatch:penguin-*) cp "$BAD_BUNDLE" "$output" ;;
  speed-probe-*:penguin-*.sha256) cp "$ARTIFACT_DIR/$base" "$output" ;;
  speed-probe-*:penguin-*) cp "$ARTIFACT_DIR/$base" "$output" ;;
  primary-network:penguin-*.sha256) cp "$ARTIFACT_DIR/$base" "$output" ;;
  primary-network:penguin-*) cp "$ARTIFACT_DIR/$base" "$output" ;;
  forced-oss-payload:penguin-*.sha256) cp "$ARTIFACT_DIR/$base" "$output" ;;
  forced-oss-payload:penguin-*) cp "$ARTIFACT_DIR/$base" "$output" ;;
  legacy:penguin-*.sha256) cp "$LEGACY_ARCHIVE.sha256" "$output" ;;
  legacy:penguin-*) cp "$LEGACY_ARCHIVE" "$output" ;;
  canonical:penguin-*.sha256) cp "$ARTIFACT_DIR/$base" "$output" ;;
  canonical:penguin-*) cp "$ARTIFACT_DIR/$base" "$output" ;;
  # The connection drops half way through the bundle, from every source.
  cut:penguin-*.sha256 | resumable:penguin-*.sha256 | block:penguin-*.sha256) cp "$ARTIFACT_DIR/$base" "$output" ;;
  cut:penguin-*)
    size="$(wc -c < "$ARTIFACT_DIR/$base" | tr -d ' ')"
    head -c "$((size / 2))" "$ARTIFACT_DIR/$base" > "$output"
    exit 18
    ;;
  resumable:penguin-*) serve "$ARTIFACT_DIR/$base" ;;
  # Holds the download open until the test lets it go, so a second install can meet the first.
  block:penguin-*)
    : > "$REQUEST_LOG.blocked"
    waited=0
    while [ ! -e "$RELEASE_FILE" ] && [ "$waited" -lt 600 ]; do
      sleep 0.1
      waited=$((waited + 1))
    done
    cp "$ARTIFACT_DIR/$base" "$output"
    ;;
  *) echo "unexpected fixture request: $url" >&2; exit 2 ;;
esac
if [ -n "$writeout" ]; then
  case "$MODE:$url" in
    speed-probe-github-fast:https://github.com/*/probe-1m.bin) printf '%s' '0.020 0.120 8738133' ;;
    speed-probe-github-fast:*aliyuncs.com*/probe-1m.bin) printf '%s' '0.100 2.100 499321' ;;
    # GitHub under the 262144 minimum, mirror well past 1.5x it: worth paying for.
    speed-probe-oss-clearly-faster:https://github.com/*/probe-1m.bin) printf '%s' '0.020 10.240 102400' ;;
    speed-probe-oss-clearly-faster:*aliyuncs.com*/probe-1m.bin) printf '%s' '0.020 3.413 307200' ;;
    # GitHub equally slow, mirror only 1.4x faster: not worth paying for, GitHub keeps it.
    speed-probe-oss-not-worth-switching:https://github.com/*/probe-1m.bin) printf '%s' '0.020 10.240 102400' ;;
    speed-probe-oss-not-worth-switching:*aliyuncs.com*/probe-1m.bin) printf '%s' '0.020 7.314 143360' ;;
    speed-probe-github-fast:*) printf '%s' '0.020 0.060 1092266' ;;
    *) printf '%s' '0.010 0.020 3276800' ;;
  esac
fi
EOF
chmod +x "$STUB_BIN/curl"
export ARTIFACT_DIR BAD_BUNDLE LEGACY_ARCHIVE ROOT_DIR PROBE64 PROBE1M PROBE64_HASH PROBE1M_HASH HOST_ASSET HOST_ASSET_HASH FIXTURE_MANIFEST_ASSET_SIZE

run_online_case() {
  name="$1"
  mode="$2"
  version="$3"
  expected="$4"
  expected_requests="$5"
  download_base_url="${6:-}"
  download_fallback_base_url="${7:-}"
  installer_path="${8:-$ROOT_DIR/install.sh}"
  source_mode="${9:-auto}"
  speed_probe="${10:-0}"
  CASE_LOG="$WORK_DIR/$name.log"
  CASE_OUTPUT="$WORK_DIR/$name.output"
  CASE_INSTALL="$WORK_DIR/$name-install"
  : > "$CASE_LOG"
  set +e
  if [ "$speed_probe" = "__unset" ]; then
    unset PENGUIN_DOWNLOAD_SPEED_PROBE
    REQUEST_LOG="$CASE_LOG" MODE="$mode" PATH="$STUB_BIN:$PATH" \
      HOME="$WORK_DIR/$name-home" PENGUIN_INSTALL_DIR="$CASE_INSTALL" \
      PENGUIN_VERSION="$version" PENGUIN_DOWNLOAD_BASE_URL="$download_base_url" \
      PENGUIN_DOWNLOAD_FALLBACK_BASE_URL="$download_fallback_base_url" \
      PENGUIN_DOWNLOAD_SOURCE="$source_mode" \
      sh "$installer_path" >"$CASE_OUTPUT" 2>&1
  else
    REQUEST_LOG="$CASE_LOG" MODE="$mode" PATH="$STUB_BIN:$PATH" \
      HOME="$WORK_DIR/$name-home" PENGUIN_INSTALL_DIR="$CASE_INSTALL" \
      PENGUIN_VERSION="$version" PENGUIN_DOWNLOAD_BASE_URL="$download_base_url" \
      PENGUIN_DOWNLOAD_FALLBACK_BASE_URL="$download_fallback_base_url" \
      PENGUIN_DOWNLOAD_SOURCE="$source_mode" PENGUIN_DOWNLOAD_SPEED_PROBE="$speed_probe" \
      sh "$installer_path" >"$CASE_OUTPUT" 2>&1
  fi
  status=$?
  set -e
  if [ "$expected" = "success" ]; then
    [ "$status" -eq 0 ] || fail_test "$name unexpectedly failed"
  else
    [ "$status" -ne 0 ] || fail_test "$name unexpectedly succeeded"
  fi
  [ "$(wc -l < "$CASE_LOG" | tr -d ' ')" -eq "$expected_requests" ] \
    || fail_test "$name made $(wc -l < "$CASE_LOG" | tr -d ' ') requests, expected $expected_requests:
$(cat "$CASE_LOG")
--- output:
$(cat "$CASE_OUTPUT" 2>/dev/null || :)"
}

run_online_case canonical canonical "" success 3
[ "$("$WORK_DIR/canonical-install/bin/penguin" --version)" = "fixture-old" ] \
  || fail_test "canonical online install did not produce a working command"
grep -q "/latest.json\$" "$WORK_DIR/canonical.log" \
  || fail_test "unstamped installer did not resolve the OSS latest metadata"
grep -q "/releases/v0.0.0-test/$HOST_ASSET\$" "$WORK_DIR/canonical.log" \
  || fail_test "unstamped installer did not lock the resolved OSS release"

# The published checksum comes first: it is what a kept download belongs to.
run_online_case stamped canonical "" success 2 "" "" "$STAMPED_INSTALLER"
[ "$(sed -n '1p' "$WORK_DIR/stamped.log")" = \
  "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.0.0-test/$HOST_ASSET.sha256" ] \
  || fail_test "stamped installer did not select its own immutable OSS release"
! grep -q "/latest.json\$" "$WORK_DIR/stamped.log" \
  || fail_test "stamped installer unexpectedly resolved latest metadata"

run_online_case stamped-fallback primary-network "" success 3 "" "" "$STAMPED_INSTALLER"
[ "$(sed -n '1p' "$WORK_DIR/stamped-fallback.log")" = \
  "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.0.0-test/$HOST_ASSET.sha256" ] \
  || fail_test "stamped installer did not try its own OSS release first"
grep -q "github.com/.*/releases/download/v0.0.0-test/$HOST_ASSET\$" "$WORK_DIR/stamped-fallback.log" \
  || fail_test "stamped installer did not fall back to the same GitHub version"

run_online_case speed-probe-github-fast speed-probe-github-fast "" success 6 "" "" "$STAMPED_INSTALLER" auto 1
[ "$(grep -c "/$HOST_ASSET\$" "$WORK_DIR/speed-probe-github-fast.log" | tr -d ' ')" -eq 1 ] \
  || fail_test "speed probe selected more than one primary bundle download"
grep -q "github.com/.*/releases/download/v0.0.0-test/$HOST_ASSET\$" "$WORK_DIR/speed-probe-github-fast.log" \
  || fail_test "speed probe did not select GitHub when it met the minimum speed"
run_online_case speed-probe-default-on speed-probe-github-fast "" success 6 "" "" "$STAMPED_INSTALLER" auto __unset
grep -q "github.com/.*/releases/download/v0.0.0-test/$HOST_ASSET\$" "$WORK_DIR/speed-probe-default-on.log" \
  || fail_test "speed probe was not enabled by default"
# Below the minimum the mirror is measured too, which is the seventh request of these two cases.
run_online_case speed-probe-oss-clearly-faster speed-probe-oss-clearly-faster "" success 7 "" "" "$STAMPED_INSTALLER" auto 1
grep -q "aliyuncs.com/.*/probe-1m.bin\$" "$WORK_DIR/speed-probe-oss-clearly-faster.log" \
  || fail_test "speed probe did not measure the OSS mirror once GitHub was below the minimum speed"
grep -q "penguin-harness-releases.oss-cn-beijing.aliyuncs.com/.*/$HOST_ASSET\$" "$WORK_DIR/speed-probe-oss-clearly-faster.log" \
  || fail_test "speed probe did not switch to OSS when it was clearly faster than a slow GitHub"

run_online_case speed-probe-oss-not-worth-switching speed-probe-oss-not-worth-switching "" success 7 "" "" "$STAMPED_INSTALLER" auto 1
grep -q "github.com/.*/releases/download/v0.0.0-test/$HOST_ASSET\$" "$WORK_DIR/speed-probe-oss-not-worth-switching.log" \
  || fail_test "speed probe left GitHub even though OSS was not faster by the switch ratio"

run_online_case speed-probe-missing-manifest speed-probe-missing-manifest "" success 4 "" "" "$STAMPED_INSTALLER" auto 1
grep -q "Download source test was inconclusive" "$WORK_DIR/speed-probe-missing-manifest.output" \
  || fail_test "missing speed probe manifest did not fall back to the compatible source policy"

run_online_case stamped-github canonical "" success 2 "" "" "$STAMPED_INSTALLER" github
grep -q "github.com/.*/releases/download/v0.0.0-test/$HOST_ASSET\$" "$WORK_DIR/stamped-github.log" \
  || fail_test "stamped installer did not honor forced GitHub mode"
run_online_case download-base-override canonical "" success 2 \
  "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.0.0-test" ""
grep -q "OSS mirror" "$WORK_DIR/download-base-override.output" \
  || fail_test "download base override did not identify the OSS mirror"
! grep -q "aliyuncs.com" "$WORK_DIR/download-base-override.output" \
  || fail_test "download base override exposed the OSS URL in normal output"
run_online_case download-fallback primary-network "" success 3 \
  "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.0.0-test" \
  "https://github.com/Prism-Shadow/penguin-harness/releases/download/v0.0.0-test"
[ "$(sed -n '1p' "$WORK_DIR/download-fallback.log")" = \
  "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.0.0-test/$HOST_ASSET.sha256" ] \
  || fail_test "download fallback did not try the primary source first"
grep -q "github.com/.*/releases/download/v0.0.0-test/$HOST_ASSET\$" "$WORK_DIR/download-fallback.log" \
  || fail_test "download fallback did not use the same-version GitHub source"
! grep -q "aliyuncs.com" "$WORK_DIR/download-fallback.output" \
  || fail_test "download fallback exposed the OSS URL in normal output"
run_online_case fallback-without-base primary-network "" success 3 "" \
  "https://example.invalid/releases/v0.0.0-test" "$STAMPED_INSTALLER"
! grep -q "example.invalid" "$WORK_DIR/fallback-without-base.log" \
  || fail_test "fallback without base should not override auto/source fallback"
grep -q "github.com/.*/releases/download/v0.0.0-test/$HOST_ASSET\$" "$WORK_DIR/fallback-without-base.log" \
  || fail_test "fallback without base did not keep the internal same-version GitHub fallback"
run_online_case outer-mismatch outer-sha-mismatch "" failure 3
run_online_case inner-mismatch inner-sha-mismatch "" failure 3
run_online_case latest-404 404 "" failure 2
run_online_case pinned-network network v0.1.4 failure 2
run_online_case pinned-legacy legacy v0.1.4 success 2
grep -q "/releases/v0.1.4/$HOST_ASSET\$" "$WORK_DIR/pinned-legacy.log" \
  || fail_test "pinned legacy did not prefer the pinned OSS asset"

# --- Stable penguin.ooo forwarder: prefer a validated immutable OSS release, but fall back to
#     GitHub when the metadata probe fails. The real installer uses a local fixture here so the
#     test isolates bootstrap routing from bundle download behavior above. ---
run_forwarder_case() {
  name="$1"
  mode="$2"
  expected_requests="$3"
  source="${4:-auto}"
  version="${5:-}"
  expected="${6:-success}"
  speed_probe="${7:-0}"
  CASE_LOG="$WORK_DIR/$name.log"
  CASE_OUTPUT="$WORK_DIR/$name.output"
  CASE_INSTALL="$WORK_DIR/$name-install"
  : > "$CASE_LOG"
  if [ -n "$version" ]; then
    archive=""
  else
    archive="$ARTIFACT_DIR/$HOST_ASSET"
  fi
  set +e
  if [ "$speed_probe" = "__unset" ]; then
    unset PENGUIN_DOWNLOAD_SPEED_PROBE
    REQUEST_LOG="$CASE_LOG" MODE="$mode" PATH="$STUB_BIN:$PATH" \
      HOME="$WORK_DIR/$name-home" PENGUIN_INSTALL_DIR="$CASE_INSTALL" \
      PENGUIN_ARCHIVE="$archive" PENGUIN_VERSION="$version" \
      PENGUIN_DOWNLOAD_SOURCE="$source" PENGUIN_DOWNLOAD_BASE_URL="" \
      PENGUIN_DOWNLOAD_FALLBACK_BASE_URL="" \
      sh "$ROOT_DIR/packages/landing/public/install.sh" >"$CASE_OUTPUT" 2>&1
  else
    REQUEST_LOG="$CASE_LOG" MODE="$mode" PATH="$STUB_BIN:$PATH" \
      HOME="$WORK_DIR/$name-home" PENGUIN_INSTALL_DIR="$CASE_INSTALL" \
      PENGUIN_ARCHIVE="$archive" PENGUIN_VERSION="$version" \
      PENGUIN_DOWNLOAD_SOURCE="$source" PENGUIN_DOWNLOAD_BASE_URL="" \
      PENGUIN_DOWNLOAD_FALLBACK_BASE_URL="" PENGUIN_DOWNLOAD_SPEED_PROBE="$speed_probe" \
      sh "$ROOT_DIR/packages/landing/public/install.sh" >"$CASE_OUTPUT" 2>&1
  fi
  status=$?
  set -e
  if [ "$expected" = "success" ]; then
    [ "$status" -eq 0 ] || fail_test "$name unexpectedly failed"
  else
    [ "$status" -ne 0 ] || fail_test "$name unexpectedly succeeded"
  fi
  [ "$(wc -l < "$CASE_LOG" | tr -d ' ')" -eq "$expected_requests" ] \
    || fail_test "$name made $(wc -l < "$CASE_LOG" | tr -d ' ') requests, expected $expected_requests:
$(cat "$CASE_LOG")
--- output:
$(cat "$CASE_OUTPUT" 2>/dev/null || :)"
  ! grep -q "aliyuncs.com" "$CASE_OUTPUT" \
    || fail_test "$name exposed the OSS URL in normal output"
}

run_forwarder_case forwarder-oss forwarder-oss 2
grep -q "/latest.json\$" "$WORK_DIR/forwarder-oss.log" \
  || fail_test "OSS forwarder did not request release metadata first"
grep -q "/releases/v0.0.0-test/install.sh\$" "$WORK_DIR/forwarder-oss.log" \
  || fail_test "OSS forwarder did not request the versioned installer"

run_forwarder_case forwarder-auto-github forwarder-auto-github 2
grep -q "github.com/.*/releases/latest/download/install.sh\$" "$WORK_DIR/forwarder-auto-github.log" \
  || fail_test "forwarder did not fall back to the GitHub installer"

run_forwarder_case forwarder-invalid-metadata forwarder-invalid-metadata 2
grep -q "github.com/.*/releases/latest/download/install.sh\$" "$WORK_DIR/forwarder-invalid-metadata.log" \
  || fail_test "invalid OSS metadata did not fall back to the GitHub installer"

run_forwarder_case forwarder-github canonical 1 github
grep -q "github.com/.*/releases/latest/download/install.sh\$" "$WORK_DIR/forwarder-github.log" \
  || fail_test "forced GitHub mode did not request the GitHub installer"

run_forwarder_case forwarder-forced-oss-no-fallback forced-oss-payload 2 oss v0.0.0-test failure
! grep -q "github.com" "$WORK_DIR/forwarder-forced-oss-no-fallback.log" \
  || fail_test "forced OSS mode unexpectedly fell back to GitHub"

run_forwarder_case forwarder-pinned canonical 3 auto v0.0.0-test
[ "$(sed -n '1p' "$WORK_DIR/forwarder-pinned.log")" = \
  "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.0.0-test/install.sh" ] \
  || fail_test "pinned forwarder did not request the versioned installer"
[ "$(sed -n '2p' "$WORK_DIR/forwarder-pinned.log")" = \
  "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.0.0-test/$HOST_ASSET.sha256" ] \
  || fail_test "pinned installer did not keep the selected release version"

run_forwarder_case forwarder-speed-probe-handoff speed-probe-github-fast 7 auto v0.0.0-test success 1
[ "$(sed -n '1p' "$WORK_DIR/forwarder-speed-probe-handoff.log")" = \
  "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/v0.0.0-test/install.sh" ] \
  || fail_test "speed probe handoff forwarder did not fetch the versioned OSS installer"
! grep -q "penguin-harness-releases.oss-cn-beijing.aliyuncs.com/.*/$HOST_ASSET\$" "$WORK_DIR/forwarder-speed-probe-handoff.log" \
  || fail_test "forwarder locked the payload source to OSS instead of letting the installer speed probe"
grep -q "github.com/.*/releases/download/v0.0.0-test/$HOST_ASSET\$" "$WORK_DIR/forwarder-speed-probe-handoff.log" \
  || fail_test "forwarder locked the payload source instead of letting the installer speed probe"
run_forwarder_case forwarder-speed-probe-default-handoff speed-probe-github-fast 7 auto v0.0.0-test success __unset
grep -q "github.com/.*/releases/download/v0.0.0-test/$HOST_ASSET\$" "$WORK_DIR/forwarder-speed-probe-default-handoff.log" \
  || fail_test "forwarder handoff did not leave speed probing enabled by default"

# --- Interruptions: whatever stopped a run, running the installer again just works. ---
REAL_TAR="$(command -v tar)"
REAL_MV="$(command -v mv)"
REAL_RM="$(command -v rm)"
export REAL_TAR REAL_MV REAL_RM
HOST_ASSET_SIZE="$(wc -c < "$ARTIFACT_DIR/$HOST_ASSET" | tr -d ' ')"

# One online run of the stamped installer (speed probe off: OSS first, same-version GitHub
# fallback in auto mode). $1 case name (log/output files), $2 stub mode, $3 install dir,
# $4 download source; the rest are installer arguments. Sets RUN_STATUS.
run_stamped() {
  rs_name="$1"
  rs_mode="$2"
  rs_install="$3"
  rs_source="$4"
  shift 4
  : > "$WORK_DIR/$rs_name.log"
  rm -f "$WORK_DIR/$rs_name.log.ranges"
  set +e
  REQUEST_LOG="$WORK_DIR/$rs_name.log" MODE="$rs_mode" PATH="$STUB_BIN:$PATH" \
    HOME="$WORK_DIR/$rs_name-home" PENGUIN_INSTALL_DIR="$rs_install" PENGUIN_VERSION="" \
    PENGUIN_DOWNLOAD_BASE_URL="" PENGUIN_DOWNLOAD_FALLBACK_BASE_URL="" \
    PENGUIN_DOWNLOAD_SOURCE="$rs_source" PENGUIN_DOWNLOAD_SPEED_PROBE=0 \
    sh "$STAMPED_INSTALLER" "$@" > "$WORK_DIR/$rs_name.output" 2>&1
  RUN_STATUS=$?
  set -e
}

asset_requests() {
  grep -c "/$HOST_ASSET\$" "$WORK_DIR/$1.log" | tr -d ' ' || :
}

no_working_dirs() {
  [ -z "$(ls -A "$1" | grep -E '^\.(install|old|staging)\.' || :)" ]
}

# An interrupted download resumes on the next run, from the other source too: the part belongs
# to the bundle's checksum, not to the host that served its first half.
RESUME_INSTALL="$WORK_DIR/resume-install"
RESUME_PART="$RESUME_INSTALL/.cache/download/$HOST_ASSET.part"
run_stamped resume-cut cut "$RESUME_INSTALL" oss
[ "$RUN_STATUS" -ne 0 ] || fail_test "a download cut half way unexpectedly succeeded"
[ "$(wc -c < "$RESUME_PART" | tr -d ' ')" -eq "$((HOST_ASSET_SIZE / 2))" ] \
  || fail_test "an interrupted download did not keep its part"
grep -q "re-running the installer resumes it" "$WORK_DIR/resume-cut.output" \
  || fail_test "an interrupted download did not say that a re-run resumes it"
run_stamped resume-continue resumable "$RESUME_INSTALL" github
[ "$RUN_STATUS" -eq 0 ] || fail_test "the re-run after an interrupted download failed"
grep -q "from GitHub (resuming at " "$WORK_DIR/resume-continue.output" \
  || fail_test "the re-run did not report resuming the download"
grep -q "^range $((HOST_ASSET_SIZE / 2)) https://github.com/" "$WORK_DIR/resume-continue.log.ranges" \
  || fail_test "the re-run did not resume from where the first run stopped"
[ "$("$RESUME_INSTALL/bin/penguin" --version)" = "fixture-old" ] \
  || fail_test "the resumed download did not install"
[ ! -e "$RESUME_INSTALL/.cache" ] || fail_test "a resumed install kept its download"

# A verified download survives a failure after it: the re-run installs it without downloading
# again. The first run's tar fails the way a full disk makes it fail, and the run says which
# step failed instead of ending on tar's own lines.
REUSE_INSTALL="$WORK_DIR/reuse-install"
cat > "$STUB_BIN/tar" <<'STUB'
#!/bin/sh
for arg in "$@"; do
  case "$arg" in
    */payload.tar.gz)
      echo "tar: penguin/lib/node_modules/fixture.js: Cannot write: No space left on device" >&2
      echo "tar: Exiting with failure status due to previous errors" >&2
      exit 2
      ;;
  esac
done
exec "$REAL_TAR" "$@"
STUB
chmod +x "$STUB_BIN/tar"
run_stamped reuse-first resumable "$REUSE_INSTALL" auto
rm -f "$STUB_BIN/tar"
[ "$RUN_STATUS" -ne 0 ] || fail_test "an install whose extraction failed unexpectedly succeeded"
[ "$(grep -c '^error:' "$WORK_DIR/reuse-first.output" | tr -d ' ')" -eq 1 ] \
  || fail_test "a failed extraction did not end with exactly one error line"
grep -q "^error: Extracting the program failed .*the verified download is kept, so it is not downloaded again" \
  "$WORK_DIR/reuse-first.output" \
  || fail_test "a failed extraction did not name the step and what a re-run reuses"
[ -f "$REUSE_INSTALL/.cache/download/$HOST_ASSET" ] \
  || fail_test "a failure after the download did not keep the verified archive"
no_working_dirs "$REUSE_INSTALL" || fail_test "a failed extraction left working directories"
run_stamped reuse-second resumable "$REUSE_INSTALL" auto
[ "$RUN_STATUS" -eq 0 ] || fail_test "the re-run with a verified download failed"
grep -q "^Using cached download $HOST_ASSET \.\.\.\$" "$WORK_DIR/reuse-second.output" \
  || fail_test "the re-run did not say it used the cached download"
[ "$(asset_requests reuse-second)" -eq 0 ] \
  || fail_test "the re-run downloaded a bundle it already had"
grep -q "^Bundle checksum OK\.\$" "$WORK_DIR/reuse-second.output" \
  || fail_test "the cached download was not verified again"

# --keep-download keeps the verified archive after a successful install.
KEEP_INSTALL="$WORK_DIR/keep-install"
run_stamped keep resumable "$KEEP_INSTALL" auto --keep-download
[ "$RUN_STATUS" -eq 0 ] || fail_test "an install with --keep-download failed"
[ -f "$KEEP_INSTALL/.cache/download/$HOST_ASSET" ] || fail_test "--keep-download did not keep the download"

# A kept part that does not match its checksum (a tail garbled by a power loss) is discarded
# and downloaded again from scratch; a part that is already whole is not downloaded again; a
# part started against another release's checksum is not resumed at all.
CORRUPT_PART_INSTALL="$WORK_DIR/corrupt-part-install"
mkdir -p "$CORRUPT_PART_INSTALL/.cache/download"
head -c "$((HOST_ASSET_SIZE / 2))" /dev/zero > "$CORRUPT_PART_INSTALL/.cache/download/$HOST_ASSET.part"
printf '%s\n' "$HOST_ASSET_HASH" > "$CORRUPT_PART_INSTALL/.cache/download/$HOST_ASSET.part.sha256"
run_stamped corrupt-part resumable "$CORRUPT_PART_INSTALL" auto
[ "$RUN_STATUS" -eq 0 ] || fail_test "an install over a corrupt part failed"
grep -q "did not match its checksum; downloading it again" "$WORK_DIR/corrupt-part.output" \
  || fail_test "a corrupt part was not reported and downloaded again"
[ "$(asset_requests corrupt-part)" -eq 2 ] \
  || fail_test "a corrupt part was not resumed once and then downloaded from scratch"

WHOLE_PART_INSTALL="$WORK_DIR/whole-part-install"
mkdir -p "$WHOLE_PART_INSTALL/.cache/download"
cp "$ARTIFACT_DIR/$HOST_ASSET" "$WHOLE_PART_INSTALL/.cache/download/$HOST_ASSET.part"
printf '%s\n' "$HOST_ASSET_HASH" > "$WHOLE_PART_INSTALL/.cache/download/$HOST_ASSET.part.sha256"
run_stamped whole-part resumable "$WHOLE_PART_INSTALL" auto
[ "$RUN_STATUS" -eq 0 ] || fail_test "an install over a part that was already whole failed"
[ "$(asset_requests whole-part)" -eq 1 ] \
  || fail_test "a whole part answered with 416 was downloaded again"

OTHER_PART_INSTALL="$WORK_DIR/other-part-install"
mkdir -p "$OTHER_PART_INSTALL/.cache/download"
head -c 100 /dev/zero > "$OTHER_PART_INSTALL/.cache/download/$HOST_ASSET.part"
printf '%064d\n' 0 > "$OTHER_PART_INSTALL/.cache/download/$HOST_ASSET.part.sha256"
run_stamped other-part resumable "$OTHER_PART_INSTALL" auto
[ "$RUN_STATUS" -eq 0 ] || fail_test "an install over another release's part failed"
[ ! -s "$WORK_DIR/other-part.log.ranges" ] || fail_test "a part of another release was resumed"

# Working directories a killed run left — this installer's own, and an old installer's in TMPDIR
# — are removed; anything that is not provably theirs, or is still fresh, is left alone.
SWEEP_INSTALL="$WORK_DIR/sweep-install"
SWEEP_TMP="$WORK_DIR/sweep-tmp"
mkdir -p "$SWEEP_INSTALL/.install.Ab12Cd/penguin/lib" "$SWEEP_INSTALL/.staging.4242/bin" \
  "$SWEEP_TMP/tmp.legacyOld1/bundle" "$SWEEP_TMP/tmp.legacyOld1/penguin/lib" \
  "$SWEEP_TMP/tmp.legacyNew1/penguin" "$SWEEP_TMP/tmp.foreign1" "$SWEEP_TMP/penguin-release.carry1"
printf 'x' > "$SWEEP_INSTALL/.install.Ab12Cd/penguin/lib/file"
printf 'x' > "$SWEEP_TMP/tmp.legacyOld1/$HOST_ASSET"
printf 'x' > "$SWEEP_TMP/tmp.legacyOld1/bundle/payload.tar.gz"
printf 'x' > "$SWEEP_TMP/tmp.legacyOld1/penguin/lib/file"
printf 'x' > "$SWEEP_TMP/tmp.legacyNew1/penguin/file"
printf 'mine' > "$SWEEP_TMP/tmp.foreign1/notes.txt"
printf 'x' > "$SWEEP_TMP/penguin-release.carry1/$HOST_ASSET"
for old in "$SWEEP_TMP/tmp.legacyOld1" "$SWEEP_TMP/tmp.foreign1" "$SWEEP_TMP/penguin-release.carry1"; do
  find "$old" -exec touch -t 202001010000 {} +
done
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$SWEEP_INSTALL" TMPDIR="$SWEEP_TMP" \
  sh "$ROOT_DIR/install.sh" --archive "$ARTIFACT_DIR/$HOST_ASSET" --no-modify-path \
  > "$WORK_DIR/sweep.output" 2>&1 \
  || fail_test "an install over stale working directories failed"
grep -q "^Removing files left by an earlier interrupted install \.\.\.\$" "$WORK_DIR/sweep.output" \
  || fail_test "the sweep of stale working directories was not reported"
no_working_dirs "$SWEEP_INSTALL" || fail_test "stale working directories in the install home were not removed"
[ ! -e "$SWEEP_TMP/tmp.legacyOld1" ] || fail_test "an old installer's stale working directory was not removed"
[ ! -e "$SWEEP_TMP/penguin-release.carry1" ] || fail_test "a stale carried release package was not removed"
[ -d "$SWEEP_TMP/tmp.legacyNew1" ] || fail_test "a working directory still in use was removed"
[ -f "$SWEEP_TMP/tmp.foreign1/notes.txt" ] || fail_test "a directory the installer did not make was removed"

# Two installs into one directory: the second is refused while the first runs, and the first is
# not disturbed. Once with flock(1), once with the pid-checked lock directory used without it.
NOFLOCK_BIN="$WORK_DIR/noflock-bin"
mkdir -p "$NOFLOCK_BIN"
old_ifs="$IFS"
IFS=:
for dir in $PATH; do
  [ -d "$dir" ] || continue
  for tool in "$dir"/*; do
    name="${tool##*/}"
    [ "$name" != "flock" ] || continue
    [ -e "$NOFLOCK_BIN/$name" ] || [ -L "$NOFLOCK_BIN/$name" ] \
      || ln -s "$tool" "$NOFLOCK_BIN/$name" 2>/dev/null || :
  done
done
IFS="$old_ifs"

check_concurrent_install() {
  cc_kind="$1"
  cc_path="$2"
  cc_install="$WORK_DIR/lock-$cc_kind-install"
  RELEASE_FILE="$WORK_DIR/lock-$cc_kind.release"
  export RELEASE_FILE
  : > "$WORK_DIR/lock-$cc_kind.log"
  rm -f "$WORK_DIR/lock-$cc_kind.log.blocked"
  REQUEST_LOG="$WORK_DIR/lock-$cc_kind.log" MODE=block PATH="$STUB_BIN:$cc_path" \
    HOME="$WORK_DIR/lock-home" PENGUIN_INSTALL_DIR="$cc_install" PENGUIN_VERSION="" \
    PENGUIN_DOWNLOAD_BASE_URL="" PENGUIN_DOWNLOAD_FALLBACK_BASE_URL="" \
    PENGUIN_DOWNLOAD_SOURCE=auto PENGUIN_DOWNLOAD_SPEED_PROBE=0 \
    sh "$STAMPED_INSTALLER" --no-modify-path > "$WORK_DIR/lock-$cc_kind-first.output" 2>&1 &
  cc_first=$!
  cc_waited=0
  while [ ! -e "$WORK_DIR/lock-$cc_kind.log.blocked" ] && [ "$cc_waited" -lt 300 ]; do
    sleep 0.1
    cc_waited=$((cc_waited + 1))
  done
  [ -e "$WORK_DIR/lock-$cc_kind.log.blocked" ] \
    || fail_test "the first install ($cc_kind) never reached its download"
  set +e
  HOME="$WORK_DIR/lock-home" PENGUIN_INSTALL_DIR="$cc_install" PATH="$cc_path" \
    sh "$ROOT_DIR/install.sh" --archive "$ARTIFACT_DIR/$HOST_ASSET" --no-modify-path \
    > "$WORK_DIR/lock-$cc_kind-second.output" 2>&1
  cc_second=$?
  set -e
  [ "$cc_second" -ne 0 ] || fail_test "a second install ($cc_kind) ran while the first held the lock"
  grep -q "^error: another PenguinHarness install into .* is running (process $cc_first)" \
    "$WORK_DIR/lock-$cc_kind-second.output" \
    || fail_test "the refused second install ($cc_kind) did not name the running one"
  ls -A "$cc_install" | grep -q '^\.install\.' \
    || fail_test "the refused second install ($cc_kind) removed the first one's working directory"
  : > "$RELEASE_FILE"
  wait "$cc_first" || fail_test "the first install ($cc_kind) failed after a second was refused"
  [ "$("$cc_install/bin/penguin" --version)" = "fixture-old" ] \
    || fail_test "the first install ($cc_kind) did not complete"
}
if command -v flock >/dev/null 2>&1; then
  check_concurrent_install flock "$PATH"
fi
check_concurrent_install pid-dir "$NOFLOCK_BIN"
[ ! -e "$WORK_DIR/lock-pid-dir-install/.installer.lock.d" ] \
  || fail_test "the lock directory outlived its install"

# A lock directory whose owner is gone (a killed run) is taken over.
STALE_LOCK_INSTALL="$WORK_DIR/stale-lock-install"
mkdir -p "$STALE_LOCK_INSTALL/.installer.lock.d"
sh -c 'exit 0' &
dead_pid=$!
wait "$dead_pid" || :
printf '%s\n' "$dead_pid" > "$STALE_LOCK_INSTALL/.installer.lock.d/pid"
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$STALE_LOCK_INSTALL" PATH="$NOFLOCK_BIN" \
  sh "$ROOT_DIR/install.sh" --archive "$ARTIFACT_DIR/$HOST_ASSET" --no-modify-path >/dev/null 2>&1 \
  || fail_test "a lock left by a killed install was not taken over"

# A run killed mid-swap (SIGKILL: no trap runs) leaves the install half replaced. The next run
# restores the previous version first — so it works even when that run then fails — and a run
# killed after the new version was verified keeps the new version.
SWAP_INSTALL="$WORK_DIR/swap-install"
export SWAP_INSTALL
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$SWAP_INSTALL" \
  sh "$ROOT_DIR/install.sh" --archive "$ARTIFACT_DIR/$HOST_ASSET" --no-modify-path >/dev/null \
  || fail_test "the install before the mid-swap kill failed"
swap_archive="$WORK_DIR/swap-upgrade.tar.gz"
make_posix_payload "$HOST_TARGET" "$swap_archive" success fixture-upgraded
write_sha256 "$swap_archive"
corrupt_archive="$WORK_DIR/swap-corrupt.tar.gz"
cp "$swap_archive" "$corrupt_archive"
cp "$swap_archive.sha256" "$corrupt_archive.sha256"
printf 'corruption' >> "$corrupt_archive"

cat > "$STUB_BIN/mv" <<'STUB'
#!/bin/sh
case "$1:$2" in
  */.staging.*/lib:"$SWAP_INSTALL/lib") kill -9 "$PPID"; exit 1 ;;
esac
exec "$REAL_MV" "$@"
STUB
chmod +x "$STUB_BIN/mv"
set +e
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$SWAP_INSTALL" PATH="$STUB_BIN:$PATH" \
  sh "$ROOT_DIR/install.sh" --archive "$swap_archive" --no-modify-path >/dev/null 2>&1
status=$?
set -e
rm -f "$STUB_BIN/mv"
[ "$status" -eq 137 ] || fail_test "the mid-swap kill did not happen (status $status)"
ls -A "$SWAP_INSTALL" | grep -q '^\.old\.' || fail_test "the mid-swap kill left no backup to recover"
set +e
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$SWAP_INSTALL" \
  sh "$ROOT_DIR/install.sh" --archive "$corrupt_archive" --no-modify-path \
  > "$WORK_DIR/swap-recover.output" 2>&1
status=$?
set -e
[ "$status" -ne 0 ] || fail_test "the corrupt archive after a mid-swap kill was accepted"
grep -q "^Restoring the installation an interrupted install left half replaced \.\.\.\$" \
  "$WORK_DIR/swap-recover.output" \
  || fail_test "the recovery of a half-replaced install was not reported"
[ "$("$SWAP_INSTALL/bin/penguin" --version)" = "fixture-old" ] \
  || fail_test "the previous version was not restored after a mid-swap kill"
[ -f "$SWAP_INSTALL/lib/fixture.txt" ] || fail_test "the restored install lost its lib directory"
no_working_dirs "$SWAP_INSTALL" || fail_test "recovery left working directories behind"
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$SWAP_INSTALL" \
  sh "$ROOT_DIR/install.sh" --archive "$swap_archive" --no-modify-path >/dev/null \
  || fail_test "the install after recovering a mid-swap kill failed"
[ "$("$SWAP_INSTALL/bin/penguin" --version)" = "fixture-upgraded" ] \
  || fail_test "the install after recovery did not install the new version"

commit_archive="$WORK_DIR/swap-commit.tar.gz"
make_posix_payload "$HOST_TARGET" "$commit_archive" success fixture-committed
write_sha256 "$commit_archive"
cat > "$STUB_BIN/rm" <<'STUB'
#!/bin/sh
if [ "$1" = "-rf" ]; then
  case "$2" in
    "$SWAP_INSTALL"/.old.*) [ ! -f "$2/.committed" ] || { kill -9 "$PPID"; exit 1; } ;;
  esac
fi
exec "$REAL_RM" "$@"
STUB
chmod +x "$STUB_BIN/rm"
set +e
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$SWAP_INSTALL" PATH="$STUB_BIN:$PATH" \
  sh "$ROOT_DIR/install.sh" --archive "$commit_archive" --no-modify-path >/dev/null 2>&1
status=$?
set -e
"$REAL_RM" -f "$STUB_BIN/rm"
[ "$status" -eq 137 ] || fail_test "the kill after the commit did not happen (status $status)"
set +e
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$SWAP_INSTALL" \
  sh "$ROOT_DIR/install.sh" --archive "$corrupt_archive" --no-modify-path >/dev/null 2>&1
set -e
[ "$("$SWAP_INSTALL/bin/penguin" --version)" = "fixture-committed" ] \
  || fail_test "a verified install killed while removing its backup was rolled back"
no_working_dirs "$SWAP_INSTALL" || fail_test "the committed backup was not removed"

# Not enough disk: the run stops before downloading (the release manifest says how big the
# bundle is) or before unpacking a local archive, with one error line giving the room needed,
# the room free and the filesystem.
cat > "$STUB_BIN/df" <<'STUB'
#!/bin/sh
echo "Filesystem 1024-blocks Used Available Capacity Mounted on"
echo "/dev/fixture 1048576 1047552 ${FIXTURE_FREE_KB:-1024} 100% /fixture mount"
STUB
chmod +x "$STUB_BIN/df"
run_online_case disk-preflight speed-probe-github-fast "" failure 5 "" "" "$STAMPED_INSTALLER" auto 1
[ "$(asset_requests disk-preflight)" -eq 0 ] || fail_test "the disk preflight let the download start"
[ "$(grep -c '^error:' "$WORK_DIR/disk-preflight.output" | tr -d ' ')" -eq 1 ] \
  || fail_test "a full disk did not end with exactly one error line"
# Manifest size 100 MiB: the whole download + the payload + a 2.6x tree, with 5 % headroom.
grep -q "^error: not enough disk space on /fixture mount that holds .*: the install needs about 478 MB free there, and 1 MB is free\." \
  "$WORK_DIR/disk-preflight.output" \
  || fail_test "the disk preflight did not give the room needed, the room free and the filesystem"
set +e
# The fixture archive is a few KiB, so this filesystem has nothing left at all.
HOME="$TEST_HOME" PENGUIN_INSTALL_DIR="$WORK_DIR/disk-local-install" PATH="$STUB_BIN:$PATH" FIXTURE_FREE_KB=0 \
  sh "$ROOT_DIR/install.sh" --archive "$ARTIFACT_DIR/$HOST_ASSET" --no-modify-path \
  > "$WORK_DIR/disk-local.output" 2>&1
status=$?
set -e
rm -f "$STUB_BIN/df"
[ "$status" -ne 0 ] || fail_test "a local install without room unexpectedly succeeded"
grep -q "^error: not enough disk space on /fixture mount" "$WORK_DIR/disk-local.output" \
  || fail_test "a local install without room did not say so"
! grep -q "^Opening installer bundle" "$WORK_DIR/disk-local.output" \
  || fail_test "a local install without room started unpacking"
[ ! -e "$WORK_DIR/disk-local-install" ] || fail_test "a local install without room left its install directory"

echo "Installer bundle, offline, rollback, online and interruption tests passed."
