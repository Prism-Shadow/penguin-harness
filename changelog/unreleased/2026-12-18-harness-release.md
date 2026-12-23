# Compose a Harness release from existing packages

[Chinese](2026-12-18-harness-release.zh.md)

Run `pnpm install --frozen-lockfile` once at the repository root to install `semver` and the other dependencies; no build is required.

Run `node scripts/pack-harness-release.mjs RELEASE.json INDEX.json OUT_DIR` once per target, with a separate output directory for each. The selected Node runtime package determines the target. If you set `target`, it must agree with the runtime and any platform-specific host. The machine running the command does not determine the target.

Set `main` to the exact name of the selected host, library or plugin that starts the application, not the resident HMR host. The composer writes the choice to `manifest.json` without running the application.

The release selects exact versions. The local index supplies the SHA-512 of each archive. If a version has multiple digests, select one with `integrity`. No installation is scanned and no package is repacked. Repeating the same selection is safe; a different manifest cannot overwrite the first one.
