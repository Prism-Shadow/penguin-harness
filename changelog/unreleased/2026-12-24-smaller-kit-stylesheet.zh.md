# 组件库的样式表更小了

- **Date:** 2026-12-24
- **Type:** refactor
- **Scope:** `kit`

[English](2026-12-24-smaller-kit-stylesheet.md)

组件库的样式表压缩后小了约 1.7 KB，组件外观不变。同一种弹簧的几档速度共用一条曲线，曲线的取点也更少。

写在 `DrawerContent` 上的类名和变量现在优先于抽屉自带的样式。以前在侧边抽屉上写 `[--drawer-content-width:50%]` 不起作用。
