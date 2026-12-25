# 应用窗口的两个表面由组件库提供

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`

[English](2026-12-25-kit-shell-panes.md)

`AppShell` 新增 `variant="panes"`：侧边栏和页面是并列的两个表面，中间一条线，顶栏下面一条线，由新组件 `AppShellSurface` 绘制。收起侧边栏后，整个窗口都是页面的表面。应用已经改用它，外观不变。
