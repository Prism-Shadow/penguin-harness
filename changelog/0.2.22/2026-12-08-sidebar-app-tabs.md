# Sidebar app rows behave like browser tabs and line up with the Session rows

- **Date:** 2026-12-08
- **Type:** feature
- **Scope:** `ui`, `web`
- **PR:** [#2076](https://github.com/Prism-Shadow/penguin-harness/pull/2076)

[中文版](2026-12-08-sidebar-app-tabs.zh.md)

Each open app's row in the sidebar's Apps group now works like a browser tab.

- **Close:** the × is always shown at the row's end.
- **More:** the "more" button before it shows only while the row is hovered or focused, or while its menu is open. Its space is kept, so the name never shifts. A touch screen has no hover, so there it is always shown.
- **The menu:** the "more" menu and the row's right-click menu are the same: Full screen and Reload. Minimize is gone: leaving an app's window for another page keeps the app running, and clicking its row brings it back.
- **Reload works:** Reload mounts the page afresh, the way a browser tab's Reload does: a workbench's iframe loads its document again and a native page starts over, in the same window and place. Before, the row's Reload rebuilt the workbench on the server and left the open frame as it was.
- **Removed from the row:** Open in new window, Move up and Move down, and the workbench's own actions (reload, version history, download as ZIP, view in Agent settings, remove). Ordering stays available by drag and by the group's sort. The workbench actions stay on the Agent settings' Workbenches rows.
- **Alignment:** an app row has the Session row's height, inset, gap and fills. Its icon sits in the box of a Session row's Agent avatar, so both lists' icons and names stand in one column.

`AppRow` takes `closeLabel` and `onClose` in place of `windowActions`. `reloadPage(id)` and `usePageReloads()` (`lib/page-reload.ts`) let any surface reload an open page.
