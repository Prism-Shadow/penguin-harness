#!/usr/bin/env bash
# End-to-end verification (Playwright + mock LLM): build plugins/core/server/web -> start mock Anthropic SSE ->
# start server (temp data root) -> run Playwright with the requested filters. SKIP_BUILD=1 skips the build.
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

if [ "${SKIP_BUILD:-0}" != "1" ]; then
  echo "== build core/server/web =="
  (cd "$ROOT" \
    && pnpm --filter @prismshadow/penguin-core build \
    && pnpm --filter @prismshadow/penguin-server build \
    && pnpm --filter @penguinharness/browser-automation build \
    && pnpm --filter @penguinharness/computer-use build \
    && pnpm --filter @penguinharness/multimodal-tools build \
    && pnpm --filter @penguinharness/storage build \
    && pnpm --filter @penguinharness/backup build \
    && pnpm --filter @prismshadow/penguin-web build) || { echo "BUILD FAILED"; exit 1; }
fi

# The preinstalled plugins' server modules (the agent browser's among them) load from the builtin
# prefix beside the server's entry, which an installed server ships and this checkout stages.
node "$ROOT/scripts/stage-dev-plugins.mjs" || { echo "STAGING THE BUILTIN PLUGINS FAILED"; exit 1; }

# The Chrome extension, for the spec that drives a Chromium of the person's own. It bundles its
# own sources alone, in under a second, so it is built here whatever SKIP_BUILD says.
node "$ROOT/packages/browser-extension/scripts/build.mjs" || { echo "BUILDING THE EXTENSION FAILED"; exit 1; }

# The `penguin` in the Agents' shells: a bundle of the CLI's sources, made in a few seconds. Without
# it the server runs them through tsx, twice as slow a start for each command.
(cd "$ROOT/packages/cli" && pnpm gen:ifaces && pnpm exec tsup) || { echo "BUILDING THE CLI FAILED"; exit 1; }

echo "== start mock LLM =="
MOCK_PORT=$MOCK_PORT node "$HERE/mock-llm.mjs" &
MOCK_PID=$!

echo "== start server =="
# PENGUIN_SEED_ADMIN_PASSWORD pins the otherwise-random seeded admin password to the
# constant the specs use (ADMIN_PASSWORD in auth.mjs).
PENGUIN_HOME="$DATA" PORT=$SRV_PORT HOST=127.0.0.1 PENGUIN_WEB_DB="$DATA/web.db" \
  PENGUIN_WEB_DIST="$ROOT/packages/web/dist" \
  PENGUIN_SEED_ADMIN_PASSWORD=penguin-2026 \
  node --import "$HERE/mock-penguin-go.mjs" "$ROOT/packages/server/dist/index.js" &
SRV_PID=$!

echo "== wait for server =="
for _ in $(seq 1 40); do
  curl -sf "$BASE_URL/" >/dev/null 2>&1 && break
  sleep 0.5
done

echo "== run playwright =="
cd "$ROOT/packages/web"
npx playwright test -c "$HERE/playwright.config.mjs" "$@"
