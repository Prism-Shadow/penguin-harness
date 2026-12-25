# 组件库的顶栏可以拖动桌面窗口

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`、`web`、`session`、`organization`、`setting`

[English](2026-12-25-kit-window-drag.md)

`PageBar` 新增 `windowDrag`，窗口最上面一行里的其他容器用 `data-window-drag` 标记。组件库保证其中的控件，以及浮在上面的菜单和对话框都能点击。应用自己的那条规则已去掉，可以拖动窗口的位置没有变化。
