# A chat's new name or state no longer goes back when the list reloads

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2391](https://github.com/Prism-Shadow/penguin-harness/pull/2391)

[中文版](2026-12-23-chat-news-over-older-lists.zh.md)

A chat that was renamed, started, finished, archived or began to wait for an approval while the sidebar was reading the list could show what it was before, until the next reload. The sidebar now keeps the newer one. Two settings of a chat changed right after each other both stay, whichever is saved last.
