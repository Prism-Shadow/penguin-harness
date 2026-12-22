# Back, forward and the sidebar toggle work again in the desktop window

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `desktop`

[中文版](2026-12-22-window-nav-clicks.zh.md)

In the desktop window, clicking back, forward or the sidebar toggle at the top left did nothing: the drag area of the row under them took the click and the window treated it as the start of a drag. The buttons now take the click in Settings and on every other page, with the sidebar open or folded.
