# Agent 用 PenguinHarness 自带的组件做应用

- **Date:** 2026-12-25
- **Type:** improvement
- **Scope:** `agent-development`, `kit`

[English](2026-12-25-parts-as-they-are.md)

Agent 做应用前要读的指南，现在写明：按钮、输入框、菜单和卡片直接用应用自带的，不改样式。这样做出来的应用，外观和操作都和 PenguinHarness 的其他部分一致。

## 细节

- 旧指南建议优先用浏览器自带的控件；现在只有纯 JavaScript 页面才这样做。
- PenguinHarness 自己的界面：缺少的组件先加进组件库，不在某个界面里单独画一份。
