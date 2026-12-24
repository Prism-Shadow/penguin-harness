# The Electron Testing plugin opens Settings again

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `plugins/penguin-testing-electron`

[中文版](2026-12-25-testing-driver-settings.zh.md)

- `openSettings` waited for the old Settings dialog and always failed. It now opens the Settings page by its address, in either UI language, also from a fresh instance's first window.
- The `page` option names the page: one of the eight, such as `access`, or `plugins/<package name>` for a plugin's options. It replaces `section`.
