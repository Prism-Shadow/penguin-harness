# The column of a sidebar that folds to its icons is a part of the kit

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`, `organization`, `session`, `setting`

[中文版](2026-12-25-kit-sidebar-column.zh.md)

`SidebarColumn` holds one column for the open and the folded sidebar, so every icon stays where it is and nothing in the lists is laid out again. The Web App's sidebar uses it instead of rules of its own. Nothing looks different.

## Details

- `SidebarOpenOnly` and `SidebarRailOnly` show in one of the two states.
- `SidebarContent keepRows` keeps the rows with an `icon` in the folded sidebar.
