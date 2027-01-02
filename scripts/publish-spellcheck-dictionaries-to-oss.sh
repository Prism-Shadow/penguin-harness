#!/bin/sh
# Publish the folder `spellcheck-dictionaries.mjs collect` made to releases/spellcheck-dictionaries/
# in Alibaba Cloud OSS. Every name holds its version: an object already there with the same bytes is
# left alone, one with other bytes stops the run, and nothing is ever replaced. The electron-*.sha256
# list goes last, so its presence says the rest is there.
#
# Usage: publish-spellcheck-dictionaries-to-oss.sh <dir>
#
# Required environment: OSS_BUCKET, OSS_REGION, OSS_ENDPOINT, OSS_PUBLIC_BASE_URL and temporary
# OSS_* credentials.
set -eu

DIR="$(cd "${1:?usage: publish-spellcheck-dictionaries-to-oss.sh <dir>}" && pwd)"
OSSUTIL_BIN="${OSSUTIL_BIN:-ossutil}"
PREFIX="releases/spellcheck-dictionaries"
: "${OSS_BUCKET:?}" "${OSS_REGION:?}" "${OSS_ENDPOINT:?}" "${OSS_PUBLIC_BASE_URL:?}"

LIST="$(cd "$DIR" && ls electron-*.sha256)"
(cd "$DIR" && sha256sum -c --quiet "$LIST")

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

# 0 the same bytes, 1 nothing there; other bytes stop the run.
in_place() {
  if ! "$OSSUTIL_BIN" cp "oss://$OSS_BUCKET/$PREFIX/$1" "$WORK_DIR/remote" \
    --endpoint "$OSS_ENDPOINT" --region "$OSS_REGION" --force --no-progress >/dev/null 2>&1; then
    return 1
  fi
  cmp -s "$DIR/$1" "$WORK_DIR/remote" || {
    echo "error: $PREFIX/$1 is already published with other bytes" >&2
    exit 1
  }
}

publish() {
  if in_place "$1"; then
    echo "already there: $1"
    return
  fi
  "$OSSUTIL_BIN" api put-object \
    --bucket "$OSS_BUCKET" \
    --key "$PREFIX/$1" \
    --body "file://$DIR/$1" \
    --forbid-overwrite \
    --cache-control "public,max-age=31536000,immutable" \
    --endpoint "$OSS_ENDPOINT" \
    --region "$OSS_REGION" >/dev/null
  in_place "$1" || {
    echo "error: $PREFIX/$1 was not stored" >&2
    exit 1
  }
  echo "published: $1"
}

(cd "$DIR" && find . -type f ! -name "$LIST" | sed 's|^\./||' | LC_ALL=C sort) > "$WORK_DIR/files"
while IFS= read -r file; do
  publish "$file"
done < "$WORK_DIR/files"
publish "$LIST"

# The app reads without credentials, at the public address.
curl -fsS "${OSS_PUBLIC_BASE_URL%/}/$PREFIX/$LIST" | cmp - "$DIR/$LIST"
echo "The dictionaries answer at ${OSS_PUBLIC_BASE_URL%/}/$PREFIX/"
