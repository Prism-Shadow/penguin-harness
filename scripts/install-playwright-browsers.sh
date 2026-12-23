#!/usr/bin/env bash
#
# Install Playwright's browsers, and the system packages they need, for one workspace package,
# with each attempt bounded in time.
#
#   scripts/install-playwright-browsers.sh <package> <browser>...
#
# CI runs this beside a build (browser-smoke, the gallery's layout checks, the nightly e2e), and
# the job waits for it once the build is done. Unbounded, a download or an apt-get that stalls
# holds the job until its own limit cancels it, with nothing in the log to say what it was
# waiting on: browser-smoke lost two runs that way on 2026-12-08, its build finished in under
# three minutes and the browsers still not there twelve minutes later. Each attempt gets
# PLAYWRIGHT_INSTALL_SECONDS (300 by default; a healthy install is done inside the build it runs
# beside, under four minutes); one that fails or runs out prints its output and is tried once
# more, which finds what the first attempt already fetched. An apt-get the first attempt left
# running is waited for first, for as long again.

set -uo pipefail

[ $# -ge 2 ] || { echo "usage: $0 <package> <browser>..." >&2; exit 2; }
package=$1
shift
limit=${PLAYWRIGHT_INSTALL_SECONDS:-300}
log=$(mktemp)
trap 'rm -f "$log"' EXIT

# timeout runs as the job's user, so it cannot stop the apt-get that Playwright starts through
# sudo: that one goes on installing after its attempt is over, holding dpkg's lock, and an attempt
# made meanwhile fails on the lock within seconds.
wait_for_apt() {
  local since=$SECONDS
  while pgrep -x 'apt-get|dpkg' >/dev/null; do
    if [ $((SECONDS - since)) -ge "$limit" ]; then
      echo "::warning::The apt-get of the first attempt is still running after another ${limit}s."
      return 1
    fi
    sleep 2
  done
}

for attempt in 1 2; do
  [ "$attempt" -eq 1 ] || wait_for_apt || exit 1
  start=$SECONDS
  # timeout signals the whole process group it starts, so pnpm and Playwright's installer stop
  # together; -k follows up with SIGKILL for one that ignores SIGTERM.
  if timeout -k 15 "$limit" pnpm --config.verify-deps-before-run=false --filter "$package" \
    exec playwright install --with-deps "$@" >"$log" 2>&1; then
    echo "Playwright browsers ($*) installed in $((SECONDS - start))s on attempt $attempt."
    exit 0
  else
    status=$?
  fi
  if [ "$status" -eq 124 ] || [ "$status" -eq 137 ]; then
    outcome="stalled past ${limit}s"
  else
    outcome="failed with exit code $status after $((SECONDS - start))s"
  fi
  echo "::warning::Installing Playwright browsers ($*) $outcome on attempt $attempt; its output follows."
  cat "$log"
done
exit 1
