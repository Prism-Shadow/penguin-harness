#!/usr/bin/env bash
# Publishes the plugins that carry their own version (scripts/pack-own-plugins.mjs packs them) to
# npm, from their tarballs.
#
# Usage: publish-own-plugins.sh <folder of tarballs> <latest|rc>
#
# release.yml runs it twice: in the npm job, before the packages that depend on them, and after
# the Release exists, from the very files attached to it. Idempotent: a version npm already has
# is skipped. Its bytes are compared with the tarball's, and a difference is reported, since the
# plugin then changed without its version moving. A name npm has never seen fails with what to do:
# trusted publishing cannot create one.
#
# npm serves a version some minutes after it took it, so this returns once npm answers with each
# version it published, or fails.
set -euo pipefail

dir="${1:?usage: publish-own-plugins.sh <folder of tarballs> <latest|rc>}"
dist_tag="${2:?usage: publish-own-plugins.sh <folder of tarballs> <latest|rc>}"
case "$dist_tag" in
  latest | rc) ;;
  *)
    echo "error: a plugin is published under latest or rc, not $dist_tag" >&2
    exit 1
    ;;
esac

on_npm() { npm view "$1" "$2" 2>/dev/null || true; }

# Whether npm's latest of $1 is known and below $2, a plain x.y.z.
latest_below() {
  local latest
  latest="$(on_npm "$1" dist-tags.latest)"
  [ -n "$latest" ] && [ "$latest" != "$2" ] &&
    [ "$(printf '%s\n' "$latest" "$2" | sort -V | head -n 1)" = "$latest" ]
}

published=()
for file in "$dir"/*.tgz; do
  if [ ! -f "$file" ]; then
    echo "No plugin tarball in $dir; nothing to publish."
    exit 0
  fi
  manifest="$(tar -xzOf "$file" package/package.json)"
  field() { printf '%s' "$manifest" | node -p "JSON.parse(require('fs').readFileSync(0, 'utf8')).$1"; }
  name="$(field name)"
  version="$(field version)"
  integrity="sha512-$(openssl dgst -sha512 -binary "$file" | base64 -w0)"
  if [ -z "$(on_npm "$name" name)" ]; then
    echo "::error::npm does not know $name, or did not answer: re-run this job once. If the name has never been published, publish $(basename "$file") once by hand (npm publish <file> --access public), set its Trusted Publisher to this workflow and the npm environment, then re-run this job."
    exit 1
  fi
  existing="$(on_npm "$name@$version" dist.integrity)"
  if [ -n "$existing" ]; then
    if [ "$existing" != "$integrity" ]; then
      echo "::warning::$name@$version is on npm as $existing, but this build carries $integrity: the plugin changed without its version moving."
    fi
    echo "$name@$version already on the registry, skipping."
    # A candidate published it under `rc`, and trusted publishing may not move a tag alone.
    # An older release dispatched again finds latest above its own version, where it belongs.
    if [ "$dist_tag" = latest ] && latest_below "$name" "$version"; then
      echo "::warning::npm's latest of $name is below $version, which this release carries. A maintainer moves it once: npm dist-tag add $name@$version latest"
    fi
    continue
  fi
  # "./" keeps npm from reading `<folder>/<name>.tgz` as a GitHub `owner/repo` shorthand: a spec
  # with a slash is a file path only when it starts with ".", "/" or "~/".
  case "$file" in
    /*) spec="$file" ;;
    *) spec="./$file" ;;
  esac
  # Left to its default, npm compares a version with the highest it has, one a candidate put under
  # `rc` included, and refuses a hotfix below it. So a release names `latest` when that moves it
  # forward. When it would not, npm is left to refuse.
  tag_args=()
  if [ "$dist_tag" = rc ] || latest_below "$name" "$version"; then
    tag_args=(--tag "$dist_tag")
  fi
  npm publish "$spec" ${tag_args[@]+"${tag_args[@]}"} --provenance --access public
  published+=("$name@$version")
done

for spec in ${published[@]+"${published[@]}"}; do
  tries=0
  until [ -n "$(on_npm "$spec" version)" ]; do
    tries=$((tries + 1))
    if [ "$tries" -ge 60 ]; then
      echo "::error::npm took $spec but does not serve it after 15 minutes. Re-run this job once it does."
      exit 1
    fi
    sleep 15
  done
  echo "npm serves $spec."
done
