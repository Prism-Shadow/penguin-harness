# “白领”主题深色模式的危险徽标在弱化表面和浮层上达到 WCAG AA

- **Date:** 2026-12-31
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#2612](https://github.com/Prism-Shadow/penguin-harness/pull/2612), [#2353](https://github.com/Prism-Shadow/penguin-harness/pull/2353)

[English](2026-12-31-danger-badge-contrast.md)

默认主题“白领”（Frost）深色模式的危险色文字（`--ui-tone-danger-fg`）由 `#f0765a` 调亮为 `#f67c60`，色相不变。它在自身底色上的对比度，在弱化表面（例如工作台的 `wb-card`）上由 4.25:1 提高到 4.55:1，在浮层（例如菜单）上由 4.47:1 提高到 4.78:1。WCAG AA 要求 4.5:1。主题对比度测试现在会在所有主题的浅色和深色模式下，测量每种色调的文字在自身底色上的对比度，底色分别叠加在页面、卡片、弱化、内嵌和浮层表面上。
