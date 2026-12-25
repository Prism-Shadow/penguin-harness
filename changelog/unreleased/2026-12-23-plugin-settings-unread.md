# Settings says when the plugins' settings could not be loaded

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `setting`

[中文版](2026-12-23-plugin-settings-unread.zh.md)

When the server did not answer, the sandbox in Settings › Agent access stayed empty, and plugins with options of their own were left out without a word. Both places now give the reason and a "Retry" button.
