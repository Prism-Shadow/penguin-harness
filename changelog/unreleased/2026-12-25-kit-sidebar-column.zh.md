# 可收起为图标的侧边栏，其中的列成为组件库的一部分

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`, `organization`, `session`, `setting`

[English](2026-12-25-kit-sidebar-column.md)

`SidebarColumn` 让侧边栏展开和收起时用同一列：每个图标都停在原位，列表里的内容不会重新排版。Web App 的侧边栏改用它，不再使用自己写的规则。外观没有变化。

## 细节

- `SidebarOpenOnly` 和 `SidebarRailOnly` 只在其中一种状态下显示。
- `SidebarContent keepRows` 让带 `icon` 的行在收起后仍然留着。
