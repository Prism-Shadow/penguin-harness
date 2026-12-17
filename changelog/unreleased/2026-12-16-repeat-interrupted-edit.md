# Edit an interrupted message again

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `web`, `library/session`
- **PR:** [#2289](https://github.com/Prism-Shadow/penguin-harness/pull/2289)

[中文版](2026-12-16-repeat-interrupted-edit.zh.md)

Fixed a bug that left **Edit** disabled after it restored an interrupted message. Each click puts the original message before your current draft. The button is disabled only while the message is being restored. On phones, **Retry** and **Edit** wrap together when they would overlap the shortcuts button.
