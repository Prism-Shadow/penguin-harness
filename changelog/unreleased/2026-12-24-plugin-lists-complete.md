# The docs list every built-in plugin

- **Date:** 2026-12-24
- **Type:** docs
- **Scope:** `docs`, `plugins`, `ci`

[中文版](2026-12-24-plugin-lists-complete.zh.md)

The table of built-in plugins on the Skills page now also has Computer Use, Backup, Task Manager, Electron Testing and the Git CLI for Agent State. Electron Testing shows the version of the release instead of 0.1.0.

`node scripts/check-plugin-lists.mjs` runs in CI. It fails when a plugin that ships has no row in that table, when the two languages have different rows, or when a plugin's version is behind the repository's.
