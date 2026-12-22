# Settings search understands what you want to do

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `setting`

[中文版](2026-12-23-settings-search-forgiving.zh.md)

"change password", "check for updates" and "退出登录" now find their settings. The search sets aside what you want to do and looks for what it is about, so "delete account" leads to the account and not to the chats that can be deleted.

## Details

- Words written together or apart and plurals are recognised ("logout", "log out", "permissions"), and more everyday words are known: dark theme, billing, chat history, 热键, 暗黑模式.
- When nothing matches, a single typing mistake is forgiven ("pasword", "快捷健").
- A search for permissions also lists Project settings, where the approval mode for new chats is.
- The command palette's settings results follow the same rules.
- When a result opens a page outside Settings, such as Models, Back brings the search back as it was.
