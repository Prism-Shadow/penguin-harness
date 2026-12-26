#!/usr/bin/env bash
# End-to-end verification (Playwright + mock LLM): build plugins/core/server/web -> start mock Anthropic SSE ->
# start server (temp data root) -> run Playwright with the requested filters. SKIP_BUILD=1 skips the build.
# MOCK_PORT and SRV_PORT move the two servers; a port already in use stops the run.
# The server gets a made-up HOME: the app shows the hosts of ~/.ssh/config and the folders of the
# home, and no picture, trace or log of a run may hold those of the person who starts it.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DATA="$(mktemp -d)"
MOCK_PORT="${MOCK_PORT:-8931}"
SRV_PORT="${SRV_PORT:-8930}"
# localhost, not 127.0.0.1: since the Workspace-preview split the server canonicalizes the
# App onto localhost and reserves 127.0.0.1 as the preview host, where /api answers 401.
export BASE_URL="http://localhost:$SRV_PORT"
export MOCK_URL="http://127.0.0.1:$MOCK_PORT"

cleanup() {
  [ -n "${MOCK_PID:-}" ] && kill "$MOCK_PID" 2>/dev/null
  [ -n "${SRV_PID:-}" ] && kill "$SRV_PID" 2>/dev/null
  rm -rf "$DATA"
}
trap cleanup EXIT

# Stops the run when something else answers on one of the two ports: the specs would create their
# accounts and Sessions on that server, and pass or fail on its data.
require_free_ports() {
  local name port host
  for name in MOCK_PORT SRV_PORT; do
    port="${!name}"
    for host in 127.0.0.1 ::1; do
      if (exec 3<>"/dev/tcp/$host/$port") 2>/dev/null; then
        echo "PORT $port IS IN USE: set $name to a free one"
        exit 1
      fi
    done
  done
}
require_free_ports

if [ "${SKIP_BUILD:-0}" != "1" ]; then
  echo "== build core/server/web =="
  (cd "$ROOT" \
    && pnpm --filter @prismshadow/penguin-core build \
    && pnpm --filter @prismshadow/penguin-server build \
    && pnpm --filter @penguinharness/browser-automation build \
    && pnpm --filter @penguinharness/computer-use build \
    && pnpm --filter @penguinharness/storage build \
    && pnpm --filter @penguinharness/backup build \
    && pnpm --filter @prismshadow/penguin-web build) || { echo "BUILD FAILED"; exit 1; }
fi

# The preinstalled plugins' server modules (the agent browser's among them) load from the builtin
# prefix beside the server's entry, which an installed server ships and this checkout stages.
node "$ROOT/scripts/stage-dev-plugins.mjs" || { echo "STAGING THE BUILTIN PLUGINS FAILED"; exit 1; }

# Again: a build takes minutes, in which another run may have taken a port.
require_free_ports

# An empty .zshrc, or zsh greets a terminal with its first-run questions.
SRV_HOME="$DATA/home"
mkdir -p "$SRV_HOME/.ssh" && chmod 700 "$SRV_HOME/.ssh"
: >"$SRV_HOME/.zshrc"
printf 'Host harbour\n  HostName 192.0.2.10\n  User demo\n' >"$SRV_HOME/.ssh/config"

echo "== start mock LLM =="
MOCK_PORT=$MOCK_PORT node "$HERE/mock-llm.mjs" &
MOCK_PID=$!

echo "== start server =="
# PENGUIN_SEED_ADMIN_PASSWORD pins the otherwise-random seeded admin password to the
# constant the specs use (ADMIN_PASSWORD in auth.mjs).
HOME="$SRV_HOME" PENGUIN_HOME="$DATA" PORT=$SRV_PORT HOST=127.0.0.1 PENGUIN_WEB_DB="$DATA/web.db" \
  PENGUIN_WEB_DIST="$ROOT/packages/web/dist" \
  PENGUIN_SEED_ADMIN_PASSWORD=penguin-2026 \
  node --import "$HERE/mock-penguin-go.mjs" "$ROOT/packages/server/dist/index.js" &
SRV_PID=$!

echo "== wait for server =="
for _ in $(seq 1 40); do
  curl -sf "$BASE_URL/" >/dev/null 2>&1 && break
  sleep 0.5
done
# Whatever answered, it has to be the server started above.
kill -0 "$SRV_PID" 2>/dev/null || { echo "THE SERVER DID NOT START"; exit 1; }

echo "== run playwright =="
cd "$ROOT/packages/web"
npx playwright test -c "$HERE/playwright.config.mjs" "$@"
