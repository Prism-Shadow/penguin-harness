# Immutable Linux x64 Release Composer

Read in [Chinese](./2026-12-18-harness-release.zh.md).

- Added `scripts/pack-harness-release.mjs` to assemble staged Linux x64 program trees into content-addressed SHA-512 `.tgz` blobs (`blob/v1/sha512:<KEY>`) and publish a deterministic, immutable `manifest.tsv`.
- Validates the pinned `runtime.json` blob, splits host, web, declared first-party library plugins, installed plugins, and carried assets into disjoint components, and verifies file and implicit ancestor directory path spellings before packing blobs or publishing `manifest.tsv`.
- Clears inherited `TAR_OPTIONS` during archive creation and enforces fail-closed immutable writes so repeated builds replay identically and conflicting overwrites are rejected.
