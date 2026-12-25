# The sidebar's search row and the row with buttons beside it are parts of the kit

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`, `setting`

[中文版](2026-12-25-kit-sidebar-rows.zh.md)

`SidebarSearch` is a search field as a row of the sidebar, and `SidebarSplitRow` is a row with buttons of its own beside it. Settings' search and the account's row at the sidebar's foot use them. Nothing looks different.

## Details

- `SearchInput` takes `icon`, which is `null` where the row around it draws the magnifier.
