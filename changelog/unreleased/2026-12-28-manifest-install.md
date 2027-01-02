# Install a release once and restart offline

- **Date:** 2026-12-28
- **Type:** feature
- **Scope:** `plugin`, `server`, `core`, `platform`
- **PR:** [#2325](https://github.com/Prism-Shadow/penguin-harness/pull/2325)

[中文版](2026-12-28-manifest-install.zh.md)

Added installation from a release manifest. After the first installation, the server can reopen the same Home without the manifest or a registry connection.

## Details

- Updated only packages whose versions changed. If an upgrade failed to write or activate, the server kept serving the previous application after a successful rollback.
- Released old application instances when reloading a plugin and stopped the session timer when a candidate failed to start.
