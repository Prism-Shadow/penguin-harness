# Compose a pinned Harness release

- **Date:** 2026-12-18
- **Type:** process
- **Scope:** `scripts`
- **PR:** [#2299](https://github.com/Prism-Shadow/penguin-harness/pull/2299)

[Chinese](2026-12-18-harness-release.zh.md)

Added `node scripts/pack-harness-release.mjs RELEASE.json INDEX.json OUT_DIR` to write an immutable `manifest.json` from existing packages. Run `pnpm install --frozen-lockfile` once at the repository root; no build is required.

The pinned Node runtime selects the target, not the build machine. Use a separate output directory per target. Set `main` to the selected package that starts the application, not the resident HMR host.

The composer checks exact versions with `semver` and preserves build metadata. The index supplies the SHA-512 digests. If a version has multiple digests, choose one with `integrity`. Repeating the same selection is safe; a different selection cannot overwrite the published manifest.
