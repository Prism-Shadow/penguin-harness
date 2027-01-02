#!/bin/sh
# Records what a PenguinHarness release sends over the network while it is used (Linux, no root).
#
#   sh scripts/network-report/run.sh WORK_DIR penguin-linux-x64.tar.gz [scenario options]
#
# WORK_DIR is a new folder; it needs about 3 GB and is yours to delete afterwards. The options go to
# scenario.py: --idle MINUTES, --plugin PACKAGE, --quiet. Two more go in the environment:
# BROWSER_DIR, a folder with a Chromium, opens the Web App too; DESKTOP, the AppImage, runs the
# desktop app. What the run wrote is in WORK_DIR/record (see record.py). This prints a summary of
# it, and fails when the leak it plants was not found.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$1
release=$(realpath "$2")
shift 2
mkdir -p "$work"
work=$(realpath "$work")
set -- --release "/mnt/release/$(basename "$release")" "$@"
if [ -n "${DESKTOP:-}" ]; then
  desktop=$(realpath "$DESKTOP")
  set -- --desktop "/mnt/appimage/$(basename "$desktop")" "$@"
fi
if [ -n "${BROWSER_DIR:-}" ]; then
  set -- --mount "chromium=$(realpath "$BROWSER_DIR")" -- python3 /mnt/scripts/scenario.py --browser /mnt/chromium/chrome "$@"
else
  set -- -- python3 /mnt/scripts/scenario.py "$@"
fi
if [ -n "${DESKTOP:-}" ]; then
  set -- --mount "appimage=$(dirname "$desktop")" "$@"
fi
python3 "$here/record.py" --work "$work" --local model.example=9099 \
  --mount "scripts=$here" --mount "release=$(dirname "$release")" "$@"
python3 "$here/summary.py" "$work"
