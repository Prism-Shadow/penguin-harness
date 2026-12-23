# Share npm package checks between the plugin installer and bootstrap

- **Date:** 2026-12-23
- **Type:** refactor
- **Scope:** `library/bootstrap`, `library/plugin`

[Chinese](2026-12-23-share-package-installation.zh.md)

Moved npm archive extraction and package checks into `library/bootstrap`. The plugin installer still checks the entire package before installing it without npm.

For a pinned library, bootstrap checks the root entry and the files it imports. A library can ship its other exports without requiring their dependencies at startup.
