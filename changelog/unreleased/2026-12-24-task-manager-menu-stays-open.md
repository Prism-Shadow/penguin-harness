# The Task Manager's menu no longer closes as the page loads

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `task-manager`

[中文版](2026-12-24-task-manager-menu-stays-open.zh.md)

The Task Manager can take a few seconds to show its first figures. If you opened the "…" menu in its top bar before that, the menu closed by itself as the figures came in, and a press at that moment seemed to do nothing. The top bar now stays as it is while the page fills, so an open menu stays open and keeps the keyboard focus.
