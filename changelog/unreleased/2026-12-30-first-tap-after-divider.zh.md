# 手指拖动之后，第一次点按就有效

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `kit`, `web`, `setting`

[English](2026-12-30-first-tap-after-divider.md)

用手指快速拖动面板边缘，再点“全屏”之类的按钮，这一下有时没有反应：在 Android、Windows 和 Linux 的 Chrome 里，快速拖动后的第一次点按会丢失。现在点一次就有效。侧边栏边缘、浮动面板、圆形工具按钮、滑块、颜色、头像裁剪和插件表格的行，拖动之后也一样。
