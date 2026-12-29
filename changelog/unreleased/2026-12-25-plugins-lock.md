# Load active plugins from one installation prefix

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/plugin`, `server`
- **PR:** [#2546](https://github.com/Prism-Shadow/penguin-harness/pull/2546)

[中文版](2026-12-25-plugins-lock.zh.md)

Penguin installed required plugins and enabled built-ins alongside user packages in `<root>/plugins/`. The version 1 `plugins.lock` recorded required and selected packages in `[[plugins]]` entries. Boot used only the names; the version and integrity fields reused available installation metadata without hashing package trees.
