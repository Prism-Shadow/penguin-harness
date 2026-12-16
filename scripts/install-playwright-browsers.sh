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
# more, which finds what the first attempt already fetched.

set -uo pipefail

[ $# -ge 2 ] || { echo "usage: $0 <package> <browser>..." >&2; exit 2; }
package=$1
shift
limit=${PLAYWRIGHT_INSTALL_SECONDS:-300}
log=$(mktemp)
trap 'rm -f "$log"' EXIT

for attempt in 1 2; do
  start=$SECONDS
  # Playwright runs apt-get through sudo. It can still hold the dpkg lock after timeout
  # stops pnpm. Keep the wait and all retries for that lock inside the second deadline.
  if timeout -k 15 "$limit" bash -c '
    attempt=$1 log=$2
    shift 2
    busy="E: Could not get lock /var/lib/dpkg/lock-frontend. It is held by process "
    until "$@" >"$log" 2>&1; do
      status=$?
      if [ "$attempt" != 2 ] || ! grep -F "$busy" "$log"; then
        exit "$status"
      fi
      sleep 5
    done
  ' install "$attempt" "$log" pnpm --config.verify-deps-before-run=false --filter "$package" \
    exec playwright install --with-deps "$@"; then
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
