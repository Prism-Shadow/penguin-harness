# 应用窗口里的 Dock 从组件库获得边线、表面和顶栏

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `session`, `web`

[English](2026-12-25-kit-dock-top-row.md)

右侧的 `Dock` 新增 `topRow`：它的顶部成为窗口顶栏的末尾，边线从顶栏下面开始。在 `AppShell variant="panes"` 里，Dock 就在页面的表面上，用外壳的线条颜色。应用的 Dock 已经改用这两项，外观不变。

右侧停靠栏旁的那一行改从行上的标记读取停靠栏的状态，不再用 `:has()`：回复每多一个词，它都要查一遍整个对话。
