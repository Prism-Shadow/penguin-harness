# An app opened from an App Center group stays open

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `packages/web`, `library/workbench`

[中文版](2026-12-24-folder-keeps-its-app-open.zh.md)

An app opened from a group in App Center, or from "Remote machine apps", could close again at once and leave you back in App Center. Before that, the group's panel could stay on the screen after you came back quickly, even in the window's top left corner. Now the app stays open and the panel goes with its page. Go back from the app and the group is open again; choose App Center in the sidebar and no group is open.
