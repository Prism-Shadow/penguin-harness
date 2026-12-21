# Compose a Linux x64 Harness release from existing packages

[Chinese](2026-12-18-harness-release.zh.md)

Run `node scripts/pack-harness-release.mjs RELEASE.json INDEX.json OUT_DIR` to write `manifest.json`. Set `main` in the release to the exact name of a selected host, library or plugin package. Its default entry starts the application, not the resident HMR host. The composer records that choice without loading code.

The release selects exact versions. The local index supplies the SHA-512 of each archive. If a version has multiple digests, select one explicitly with `integrity`. No installation is scanned and no package is repacked. Repeating the same selection is safe; a different manifest cannot overwrite the first one.
