# Settings search finds a setting however you write it

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `setting`

[中文版](2026-12-23-settings-search-forgiving.zh.md)

"logout", "permissions" and "退出登录" now find their settings. The search takes words written together or apart, plurals, and longer forms of a word it knows.

## Details

- A search for permissions also lists Project settings, where the approval mode for new chats is.
- The command palette's settings results follow the same rules.
