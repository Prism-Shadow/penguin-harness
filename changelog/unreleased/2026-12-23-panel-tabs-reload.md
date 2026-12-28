# The panel's tabs come back after a restart

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2345](https://github.com/Prism-Shadow/penguin-harness/pull/2345)

[中文版](2026-12-23-panel-tabs-reload.zh.md)

After a reload or a restart, only the tab in front of a conversation's panel was left. Now every tab comes back where it was: Files, the terminal, Trace, apps and the App Center, on the right and at the bottom. The tab in front loads at once, the others when you choose them. If an app is gone or a terminal has ended, its tab says so. The tabs also stay with their conversation when you switch to another Project and back, two windows no longer undo each other's, and a deleted conversation's are forgotten. If somebody else signs in in the same browser, they find none of your apps' tabs; if you sign in again yourself, yours are still there.
