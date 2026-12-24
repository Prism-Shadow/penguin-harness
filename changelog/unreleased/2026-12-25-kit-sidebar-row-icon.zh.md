# 侧边栏行的固定图标成为组件库的一部分

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`, `organization`, `project`, `session`, `setting`

[English](2026-12-25-kit-sidebar-row-icon.md)

`SidebarMenuButton` 新增 `icon` 属性：侧边栏收起为图标时，这个图标留在原位。Web App 的侧边栏改用它，不再使用自己写的行。外观没有变化。

## 细节

- `SidebarMenuIcon` 是单独的图标格子，用于不是按钮的行，例如搜索框。
