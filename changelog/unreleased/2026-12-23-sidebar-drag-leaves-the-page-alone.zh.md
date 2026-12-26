# 拖动侧边栏边缘的开销减少四分之一

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `kit`

[English](2026-12-23-sidebar-drag-leaves-the-page-alone.md)

拖动侧边栏边缘的开销减少约四分之一，电脑繁忙时也能更紧地跟随指针。

## 细节

- 拖动期间，`SidebarResizeHandle` 把 `--sidebar-width` 写在侧边栏上，松开后才写到 `SidebarProvider`。此前每移动一步，都要重新计算页面上 150 多个元素的样式。
- 侧边栏以外读取 `--sidebar-width` 的元素，会在松开时得到新宽度，拖动期间不变；加上 `data-beside-sidebar`，拖动期间也会跟着变。
- 在长对话旁用脚本模拟拖动，有绘制的帧耗时中位数从 4.8 毫秒降到 3.3 毫秒。
