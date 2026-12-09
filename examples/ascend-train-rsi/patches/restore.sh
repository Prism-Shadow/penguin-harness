#!/usr/bin/env bash
# Remove the retained Ascend training RSI patch modules from a run root and
# return it to the delivered baseline surface.
#
# Usage: ./restore.sh <run-root>
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
target="${1:?usage: restore.sh <run-root>}"

removed=0

for name in 10_solve_tril.py 20_ddp_replicate.py 30_gdn_lean.py; do
  dest="$target/rsi_patches/$name"
  if [ -e "$dest" ]; then
    if cmp -s "$here/modules/$name" "$dest"; then
      rm -f "$dest"
      echo "removed rsi_patches/$name"
      removed=$((removed + 1))
    else
      echo "warning: keeping $dest (does not match the bundle)" >&2
    fi
  fi
done

if [ -e "$target/sitecustomize.py" ]; then
  if cmp -s "$here/modules/sitecustomize.py" "$target/sitecustomize.py"; then
    rm -f "$target/sitecustomize.py"
    echo "removed sitecustomize.py"
    removed=$((removed + 1))
  else
    echo "warning: keeping $target/sitecustomize.py (does not match the loader)" >&2
  fi
fi

rmdir "$target/rsi_patches" 2>/dev/null || true
echo "restored the baseline surface in $target ($removed file(s) removed)"
