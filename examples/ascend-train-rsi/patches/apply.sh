#!/usr/bin/env bash
# Install the retained Ascend training RSI patch modules into a run root.
#
# Usage: ./apply.sh <run-root> [10|20|30 ...]
#
# The run root must already contain the fixed harness (train_step.py and
# train_eval.sh). The loader is written to <run-root>/sitecustomize.py and the
# modules to <run-root>/rsi_patches/NN_*.py. train_eval.sh puts <run-root> on
# PYTHONPATH, so sitecustomize.py is imported at interpreter start and imports
# the modules in filename order.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
target="${1:?usage: apply.sh <run-root> [10|20|30 ...]}"
shift || true

if [ ! -f "$target/train_step.py" ]; then
  echo "error: $target does not contain train_step.py; point at the fixed run root" >&2
  exit 1
fi

mkdir -p "$target/rsi_patches"

if [ -e "$target/sitecustomize.py" ] && ! cmp -s "$here/modules/sitecustomize.py" "$target/sitecustomize.py"; then
  echo "error: $target/sitecustomize.py exists and is not this loader" >&2
  echo "       move it aside, or start from a clean run root, before applying" >&2
  exit 1
fi
install -m 0644 "$here/modules/sitecustomize.py" "$target/sitecustomize.py"

if [ "$#" -eq 0 ]; then
  set -- 10 20 30
fi

for prefix in "$@"; do
  src="$(ls "$here/modules/${prefix}_"*.py 2>/dev/null | head -1 || true)"
  if [ -z "$src" ]; then
    echo "error: no module with prefix $prefix in $here/modules" >&2
    exit 1
  fi
  dest="$target/rsi_patches/$(basename "$src")"
  if [ -e "$dest" ] && ! cmp -s "$src" "$dest"; then
    echo "warning: replacing $dest" >&2
  fi
  install -m 0644 "$src" "$dest"
  echo "installed $(basename "$src")"
done

echo "applied the retained bundle to $target"
