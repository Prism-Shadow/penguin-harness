#!/usr/bin/env sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
VERSION="${1:-$(cat "${SCRIPT_DIR}/VERSION")}"
IMAGE="${RSI_EVAL_IMAGE:-rsi-codex-cell:${VERSION}}"

docker build --build-arg "CODEX_VERSION=${VERSION}" -t "$IMAGE" "$SCRIPT_DIR"
echo "built ${IMAGE}"
