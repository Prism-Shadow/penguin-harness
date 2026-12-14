# Web：压缩阈值确认框不再被上下文面板挡住

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`, `ui`
- **PR:** [#2204](https://github.com/Prism-Shadow/penguin-harness/pull/2204)

[English](2026-12-14-fix-context-threshold-confirm.md)

在输入区的上下文面板里拖动阈值标记，会在面板保持打开的同时弹出确认框。面板原先位于 `popover` 层，绘制在所有对话框之上；两者重叠时（1024 宽的窗口、手机上的底部弹层），面板挡住了确认框的阈值输入框或「保存」按钮，点在那里的操作落到了面板上。面板现改在 `menu` 层，与页面其余部分一起被对话框的遮罩盖住。`packages/ui/src/layers.css` 中 `menu` 一项写明了这一情形：经 portal 挂载、在自己打开的对话框之下保持打开的面板。新增浏览器测试 `packages/web/e2e/context-threshold.spec.mjs`，在 1024 宽与手机宽度下，经由面板原先挡住的位置保存拖动得到的阈值。
