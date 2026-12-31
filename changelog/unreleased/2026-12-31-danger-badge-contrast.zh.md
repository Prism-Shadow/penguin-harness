# “白领”主题深色模式的危险徽标在弱化表面和浮层上达到 WCAG AA

- **Date:** 2026-12-31
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#2612](https://github.com/Prism-Shadow/penguin-harness/pull/2612), [#2353](https://github.com/Prism-Shadow/penguin-harness/pull/2353)

[English](2026-12-31-danger-badge-contrast.md)

默认主题“白领”（Frost）深色模式的危险色文字（`--ui-tone-danger-fg`）略微调亮，由 `#f0765a` 改为 `#f67c60`。危险徽标的对比度在弱化表面（例如工作台的 `wb-card`）上达到 4.55:1，在浮层（例如菜单）上达到 4.78:1；此前两者都低于 WCAG AA 要求的 4.5:1。
