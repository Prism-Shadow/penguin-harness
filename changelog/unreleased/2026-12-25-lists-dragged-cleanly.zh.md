# 侧边栏里的行拖动起来和应用一样干净

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `kit`, `web`, `web-plugin`

[English](2026-12-25-lists-dragged-cleanly.md)

在侧边栏拖动对话、文件夹或打开的应用，或在模型库拖动 Provider 时，拿在手里的只有这一行。其他行会让出它要放的位置，不再用一条细线表示；按 Esc 就放回原处。

打开的应用现在也可以拖到列表的最后。

写给插件作者：`@prismshadow/penguin-web-plugin` 去掉了 `isOpenPageDrag`。应用自己的行不再使用浏览器的拖放，它已经没有可判断的内容。
