#!/usr/bin/env bash
# The extension's end-to-end run: builds dist/, then loads it into Playwright's Chromium under
# Xvfb (--load-extension, --silent-debugger-extension-api).
#
#   bash packages/browser-extension/e2e/run.sh [<shots dir>]          the real chain (run.mjs)
#   bash packages/browser-extension/e2e/run.sh --stub [<shot.png>]    against a stub (run-stub.mjs)
#
# The real run starts this checkout's server (packages/server/dist, serving packages/web/dist)
# on a throwaway data root and drives the extension with this checkout's CLI
# (packages/cli/dist); it builds any of the three that is missing (SKIP_BUILD=1 never builds).
# Every /api/builtin-browser route belongs to the preinstalled browser-automation plugin, whose
# server module loads from the builtin prefix beside the server's entry, as an installed
# server's does; the run stages that prefix (scripts/stage-dev-plugins.mjs) and, when a plugin
# it stages is not built, builds the plugins first. The stub run needs none of this.
#
# Needs xvfb-run, xwd (for the pictures), xdotool (the stub run accepts Chrome's permission
# prompt with it) and Playwright's Chromium (pnpm exec playwright install chromium). Node >= 24:
# the stub server imports src/wire.ts through type stripping.
#
# E2E_HEADLESS=1 runs either without a window: no Xvfb, no pictures, and the stub run leaves out the
# cookie import, whose first Allow brings Chrome's own prompt.
set -euo pipefail

under_xvfb() {
  if [ "${E2E_HEADLESS:-0}" = "1" ]; then exec "$@"; fi
  exec xvfb-run -a -s "-screen 0 1280x860x24" "$@"
}

MODE=real
if [ "${1:-}" = "--stub" ]; then
  MODE=stub
  shift
fi
OUT=${1:-}

cd "$(dirname "$0")/.."
ROOT="$(cd ../.. && pwd)"

if [ "$MODE" = "real" ] && [ "${SKIP_BUILD:-0}" != "1" ]; then
  [ -f "$ROOT/packages/server/dist/index.js" ] ||
    (cd "$ROOT" && pnpm --filter @prismshadow/penguin-core build && pnpm --filter @prismshadow/penguin-server build)
  [ -f "$ROOT/packages/cli/dist/penguin.js" ] || (cd "$ROOT" && pnpm --filter @prismshadow/penguin-cli build)
  [ -f "$ROOT/packages/web/dist/index.html" ] ||
    (cd "$ROOT" && pnpm --filter @prismshadow/penguin-ui --filter @prismshadow/penguin-web build)
fi

if [ "$MODE" = "real" ]; then
  # The throwaway root's Projects list the preinstalled plugins when they are created; their
  # server modules come from this prefix. Staging refuses a plugin that is not built.
  if ! node "$ROOT/scripts/stage-dev-plugins.mjs"; then
    [ "${SKIP_BUILD:-0}" != "1" ] || exit 1
    (cd "$ROOT" && pnpm --filter "@penguinharness/*" --filter "!@penguinharness/sandbox-*" build)
    node "$ROOT/scripts/stage-dev-plugins.mjs"
  fi
fi

node scripts/build.mjs

if [ "$MODE" = "stub" ]; then
  if [ -n "$OUT" ]; then
    E2E_SCREENSHOT="$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")"
    export E2E_SCREENSHOT
  fi
  under_xvfb node e2e/run-stub.mjs
fi

if [ -n "$OUT" ]; then
  mkdir -p "$OUT"
  E2E_SHOTS="$(cd "$OUT" && pwd)"
  export E2E_SHOTS
fi
under_xvfb node e2e/run.mjs
