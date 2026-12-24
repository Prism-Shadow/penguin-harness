# A sidebar row's fixed icon is a part of the kit

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`, `organization`, `project`, `session`, `setting`

[中文版](2026-12-25-kit-sidebar-row-icon.zh.md)

`SidebarMenuButton` takes the row's `icon`, which stays where it is while the sidebar folds to its icons. The Web App's sidebar uses it instead of a row of its own. Nothing looks different.

## Details

- `SidebarMenuIcon` is the icon's cell by itself, for a row that is no button, such as a search field.
