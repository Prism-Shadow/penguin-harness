#!/bin/sh
# Minimal one-time POSIX bootstrap for a pinned Harness release manifest (schemaVersion 1).
#
# Usage: bootstrap.sh <program-dir> <home-dir> <manifest.json> <registry-url>
#   First-run only: acquires the verified runtime, host, and bin/penguin-server launcher, then
#   hands off to bin/penguin-server. Never inspects Home state, overwrites an existing
#   installation, or swaps unrelated files in bin/.
set -eu

USAGE="usage: bootstrap.sh <program-dir> <home-dir> <manifest.json> <registry-url>"
[ "$#" -eq 4 ] || { printf '%s\n' "$USAGE" >&2; exit 2; }

fail() {
  printf 'error: %s\n' "$1" >&2
  exit 1
}

abs_path() {
  case "$1" in
    /*) printf '%s\n' "$1" ;;
    *) printf '%s/%s\n' "$PWD" "$1" ;;
  esac
}

PROGRAM_DIR="$(abs_path "$1")"
HOME_DIR="$(abs_path "$2")"
MANIFEST="$(abs_path "$3")"
REGISTRY="${4%/}"
RUNTIME_DIR="$PROGRAM_DIR/node"
HOST_DIR="$PROGRAM_DIR/host"
BIN_DIR="$PROGRAM_DIR/bin"
LAUNCHER="$BIN_DIR/penguin-server"

exists_any() {
  [ -e "$1" ] || [ -L "$1" ]
}

refuse_existing() {
  if [ -f "$LAUNCHER" ] && [ -x "$LAUNCHER" ]; then
    fail "existing installation found in $PROGRAM_DIR; launcher is already placed — continue with $LAUNCHER (for an unfinished first-time install, pass PENGUIN_HOME, PENGUIN_RELEASE_MANIFEST, and PENGUIN_RELEASE_REGISTRY)"
  fi
  for p in "$RUNTIME_DIR" "$HOST_DIR" "$LAUNCHER"; do
    if exists_any "$p"; then
      fail "existing installation found in $PROGRAM_DIR; refusing to overwrite"
    fi
  done
}

refuse_existing

[ -f "$MANIFEST" ] || fail "manifest not found: $MANIFEST"
case "$REGISTRY" in
  http://*|https://*) ;;
  *) fail "registry URL must start with http:// or https://" ;;
esac
case "$REGISTRY" in
  *[[:space:]]*) fail "registry URL must not contain whitespace" ;;
esac
for tool in curl tar gzip openssl; do
  command -v "$tool" >/dev/null 2>&1 || fail "$tool is required"
done

# Delegate manifest field extraction to an existing JSON tool (no shell JSON parser).
read_pair() {
  if command -v jq >/dev/null 2>&1; then
    jq -er '
      def fmt(role; p): "\(role)|\(p.name)|\(p.version)|\(p.integrity)";
      if .schemaVersion != 1 then error("unsupported schemaVersion") else . end |
      (.packages | map(select(.role == "runtime"))) as $rt |
      (.packages | map(select(.role == "host"))) as $host |
      if ($rt | length) != 1 then error("expected exactly one runtime package")
      elif ($host | length) != 1 then error("expected exactly one host package")
      else fmt("runtime"; $rt[0]), fmt("host"; $host[0])
      end
    ' "$MANIFEST"
  elif command -v python3 >/dev/null 2>&1; then
    python3 -c '
import json, sys
with open(sys.argv[1], encoding="utf-8") as fh:
    doc = json.load(fh)
if doc.get("schemaVersion") != 1:
    raise SystemExit("unsupported schemaVersion")
pkgs = doc.get("packages") or []
rt = [p for p in pkgs if p.get("role") == "runtime"]
host = [p for p in pkgs if p.get("role") == "host"]
if len(rt) != 1:
    raise SystemExit("expected exactly one runtime package")
if len(host) != 1:
    raise SystemExit("expected exactly one host package")
for role, p in (("runtime", rt[0]), ("host", host[0])):
    print("|".join((role, str(p["name"]), str(p["version"]), str(p["integrity"]))))
' "$MANIFEST"
  else
    fail "jq or python3 is required to read manifest.json"
  fi
}

mkdir -p "$PROGRAM_DIR"
STAGE="$(mktemp -d "$PROGRAM_DIR/.bootstrap.XXXXXX")"
PLACED_NODE=0
PLACED_HOST=0
PLACED_LAUNCHER=0

cleanup() {
  if [ "$PLACED_LAUNCHER" -eq 1 ]; then rm -f "$LAUNCHER"; fi
  if [ "$PLACED_HOST" -eq 1 ]; then rm -rf "$HOST_DIR"; fi
  if [ "$PLACED_NODE" -eq 1 ]; then rm -rf "$RUNTIME_DIR"; fi
  if [ -n "${STAGE:-}" ]; then rm -rf "$STAGE"; fi
}
trap cleanup EXIT HUP INT TERM

PAIRS="$(read_pair)" || fail "failed to read runtime/host entries from $MANIFEST"

stage_package() {
  role="$1"; name="$2"; version="$3"; integrity="$4"
  case "$name" in ''|*..*|*[[:space:]]*) fail "invalid $role package name: $name" ;; esac
  case "$version" in ''|*..*|*[[:space:]]*|*/*) fail "invalid $role version: $version" ;; esac
  case "$integrity" in sha512-*) ;; *) fail "invalid $role integrity (expected sha512-...)" ;; esac
  short="${name#*/}"
  url="$REGISTRY/$name/-/$short-$version.tgz"
  tgz="$STAGE/$role.tgz"
  extract="$STAGE/extract-$role"

  curl -fsSL -o "$tgz" -- "$url" || fail "failed to download $name@$version"
  actual="sha512-$(openssl dgst -sha512 -binary "$tgz" | openssl base64 -A)"
  [ "$actual" = "$integrity" ] || fail "sha512 integrity mismatch for $name@$version"

  mkdir -p "$extract"
  tar -xzf "$tgz" -C "$extract" || fail "failed to extract $name@$version"
  [ -d "$extract/package" ] || fail "unexpected tarball layout for $name@$version (missing package/)"
}

found_runtime=0
found_host=0
OLD_IFS="$IFS"
IFS='
'
for line in $PAIRS; do
  IFS='|' read -r role name version integrity <<EOF
$line
EOF
  case "$role" in
    runtime) stage_package "$role" "$name" "$version" "$integrity"; found_runtime=1 ;;
    host) stage_package "$role" "$name" "$version" "$integrity"; found_host=1 ;;
    *) fail "unexpected entry role: $role" ;;
  esac
done
IFS="$OLD_IFS"

[ "$found_runtime" -eq 1 ] && [ "$found_host" -eq 1 ] || fail "manifest missing runtime or host"
STAGED_NODE="$STAGE/extract-runtime/package/bin/node"
STAGED_HOST="$STAGE/extract-host/package"
[ -x "$STAGED_NODE" ] || fail "verified runtime missing executable bin/node"
[ -f "$STAGED_HOST/package.json" ] || fail "verified host missing package.json"

# Validate host main inside staging before placing or re-entering anything.
HOST_MAIN_REL="$("$STAGED_NODE" -e '
const fs = require("node:fs");
const path = require("node:path");
const hostDir = path.resolve(process.argv[1]);
const pkg = JSON.parse(fs.readFileSync(path.join(hostDir, "package.json"), "utf8"));
if (typeof pkg.main !== "string" || !pkg.main) process.exit(1);
const resolved = path.resolve(hostDir, pkg.main);
const rel = path.relative(hostDir, resolved);
if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) process.exit(1);
if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) process.exit(2);
const realHost = fs.realpathSync(hostDir);
const realEntry = fs.realpathSync(resolved);
const realRel = path.relative(realHost, realEntry);
if (realRel.startsWith("..") || path.isAbsolute(realRel)) process.exit(1);
process.stdout.write(rel.split(path.sep).join("/"));
' "$STAGED_HOST")" || fail "host main entry not found or invalid in $STAGED_HOST/package.json"

case "$HOST_MAIN_REL" in
  ''|/*|*..*|*[!A-Za-z0-9._/-]*) fail "unsupported characters in host main entry: $HOST_MAIN_REL" ;;
esac

# Emit the standalone launcher matching scripts/launchers/penguin's $DIR/node/bin/node layout.
cat > "$STAGE/penguin-server" <<EOF
#!/bin/sh
SOURCE=\$0
while [ -h "\$SOURCE" ]; do
  DIR=\$(cd -P "\$(dirname "\$SOURCE")" >/dev/null 2>&1 && pwd)
  SOURCE=\$(readlink "\$SOURCE")
  case \$SOURCE in
    /*) ;;
    *) SOURCE="\$DIR/\$SOURCE" ;;
  esac
done
DIR=\$(dirname "\$(cd -P "\$(dirname "\$SOURCE")" >/dev/null 2>&1 && pwd)")
exec "\$DIR/node/bin/node" "\$DIR/host/$HOST_MAIN_REL" "\$@"
EOF
chmod 755 "$STAGE/penguin-server"

# Re-check immediately before placing; never swap or touch unrelated files in bin/.
refuse_existing
mv "$STAGE/extract-runtime/package" "$RUNTIME_DIR" || fail "failed to place node"
PLACED_NODE=1
mv "$STAGE/extract-host/package" "$HOST_DIR" || fail "failed to place host"
PLACED_HOST=1
mkdir -p "$BIN_DIR" || fail "failed to create bin directory"
ln "$STAGE/penguin-server" "$LAUNCHER" || fail "failed to place bin/penguin-server (already exists?)"
PLACED_LAUNCHER=1

PLACED_NODE=0
PLACED_HOST=0
PLACED_LAUNCHER=0
rm -rf "$STAGE"
STAGE=""
trap - EXIT HUP INT TERM

export PENGUIN_HOME="$HOME_DIR"
export PENGUIN_RELEASE_MANIFEST="$MANIFEST"
export PENGUIN_RELEASE_REGISTRY="$REGISTRY"
exec "$LAUNCHER"
