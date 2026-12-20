# Compose a Linux x64 Harness release from existing packages

[Chinese](2026-12-18-harness-release.zh.md)

Run `node scripts/pack-harness-release.mjs RELEASE.json INDEX.json OUT_DIR` to write `manifest.tsv`. The release selects exact package versions. The local index supplies the SHA-512 of each published archive. If a version has multiple digests, select one explicitly with `integrity`.

The command neither reads an installation nor repacks files. Updating the Setting library changes its own entry without changing the Host pin. Repeating the same selection is safe; a different manifest cannot overwrite the first one.
