# Compose a Linux x64 Harness release

[Chinese](2026-12-18-harness-release.zh.md)

`scripts/pack-harness-release.mjs` combines a pinned runtime and a staged Harness directory into `manifest.tsv`. The manifest fixes the version and SHA-512 digest of each component. Repeating the build with identical inputs reuses the same archives. Conflicting outputs are rejected.

The carried HMR selection (`lib/dist/hmr/harness.json`) is a separate asset. Changing the selected Web bundle alone no longer changes the Host digest. Changing a resident dependency still does.

The release carries each library plugin once, from the server’s `dist/app-plugins/`. Use `--skip-app-plugins` when staging the plugin prefix and carried store for this layout. Other builds keep their existing defaults.
