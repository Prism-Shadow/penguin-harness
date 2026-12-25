# 侧边栏的搜索行和旁边带按钮的行成为组件库的一部分

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`, `setting`

[English](2026-12-25-kit-sidebar-rows.md)

`SidebarSearch` 是作为侧边栏一行的搜索框，`SidebarSplitRow` 是旁边带有按钮的一行。设置里的搜索框和侧边栏底部的账号行改用它们。外观没有变化。

## 细节

- `SearchInput` 新增 `icon` 属性：由外层的行来画放大镜时，设为 `null`。
