# A chat's new name or state no longer goes back when the list reloads

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2391](https://github.com/Prism-Shadow/penguin-harness/pull/2391)

[中文版](2026-12-23-chat-news-over-older-lists.zh.md)

A chat that was renamed, started, finished, archived or began to wait for an approval while the sidebar was reading the list could show what it was before. The sidebar now keeps the newer one.

## Details

- The list is asked for once and answers a moment later. What the app hears of a chat in between now stands against that answer: its title, its run state, its background work, its approvals, whether its messages can be saved, and changes you make in the window.
- Before, the older row stayed until the next reload. A new chat's title could be missing until then.
- A chat you archive while the list is loading stays out of it, and its folder's count is right.
- A chat you delete while the first list is loading no longer leaves the sidebar loading for good.
- Two settings of a chat changed right after each other both stay, whichever is saved last.
