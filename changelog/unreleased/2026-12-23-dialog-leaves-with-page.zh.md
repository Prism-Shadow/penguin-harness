# 对话框随打开它的页面一起离开

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `ui`, `web`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2442](https://github.com/Prism-Shadow/penguin-harness/pull/2442)

[English](2026-12-23-dialog-leaves-with-page.md)

打开对话框后按返回，对话框会留在返回后的页面上，按 Esc 也关不掉。现在它随页面一起离开；回到那个页面时它仍然开着。菜单、选择器、弹出说明和放大的图片也随页面离开。

## 细节

- `@prismshadow/penguin-ui` 新增 `bodyPortal`：在文档的 body 中绘制浮层，并让它随页面一起隐藏。该包中由页面打开的浮层都改用它。
