# The panel's tabs come back after a restart

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-23-panel-tabs-reload.zh.md)

After a reload or a restart, only the tab in front of a conversation's panel was left. Now every tab comes back where it was: Files, the terminal, Trace, apps and the App Center, on the right and at the bottom. The tab in front loads at once, the others when you choose them. Files shows the file you were reading, at the same place. If the file or an app is gone, or a terminal has ended, its tab says so. The tabs also stay with their conversation when you switch to another Project and back, two windows no longer undo each other's, and a deleted conversation's are forgotten.
