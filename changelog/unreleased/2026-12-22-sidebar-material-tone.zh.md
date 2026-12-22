# Frost 的侧边栏与 macOS 原生侧边栏一致

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `ui`

[English](2026-12-22-sidebar-material-tone.md)

在 macOS 的侧边栏材质上，Frost 的侧边栏在浅色和深色模式下都与原生侧边栏的灰度相近。此前两种模式下都偏深。

## 细节

- Frost 铺在材质上的填充色不透明度从 60% 提高到 80%，窗口后面的桌面偏亮或偏暗时，侧边栏的变化更小。
- 不透明的侧边栏没有变化：包括浏览器、Windows 和 Linux、开启“减少透明度”时，以及 Primer、Console 和 Doodle 主题。
