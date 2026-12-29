# Closed Temporary chats stay closed after a reload

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2448](https://github.com/Prism-Shadow/penguin-harness/pull/2448)

[中文版](2026-12-23-closed-temporary-chats-stay-closed.zh.md)

In company mode, a chat closed in the sidebar's Temporary group came back when the page was reloaded with that chat still open. It now stays closed until you open it again, from its ticket for example, or go back to it. Then it is listed at once. Before, a chat you opened again right after closing it was missing from the group until the page was reloaded. Opening a chat that is listed no longer moves its row to the top.
