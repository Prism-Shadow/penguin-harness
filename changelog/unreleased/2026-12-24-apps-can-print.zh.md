# 应用里的打印按钮可以用了

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`, `agent-development`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2483](https://github.com/Prism-Shadow/penguin-harness/pull/2483)

[English](2026-12-24-apps-can-print.md)

以前，在 Agent 为你做的应用里点“打印”没有反应：PenguinHarness 显示应用的框架不允许打开浏览器的打印窗口。现在会打开打印窗口，并且只打印应用的页面。

## 细节

- 打印出来的就是页面当时的样子：输入和选择的内容、绘制的图形，以及屏幕上需要滚动才能看完的列表的每一行。即使 PenguinHarness 是深色，打印也始终是浅色底。
- 已有的应用不需要修改。
- 页面仍然不能打开浏览器自带的 `alert`、`confirm` 和 `prompt` 窗口，它们会让整个 PenguinHarness 停住。
- 如果页面另开一个窗口、在那里打印，仍然不行。应用的编写指南会告诉 Agent 在页面里直接用 `window.print()` 打印。
