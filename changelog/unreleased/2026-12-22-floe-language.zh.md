# Floe：回复里的原生界面

- **Date:** 2026-12-22
- **Type:** feat
- **Scope:** `floe`, `cli`, `messaging`
- **PR:** [#2351](https://github.com/Prism-Shadow/penguin-harness/pull/2351)

[English](2026-12-22-floe-language.md)

回复可以带上原生界面：带变化和来源的数字、图表、步骤、时间线、选项、表单，以及数字跟着滑块变化的小计算器。Agent 用标签把它们写在普通 Markdown 里，不运行模型写的任何代码。

## 细节

- `@prismshadow/floe` 是这门语言：回复收到多少都能得到一棵树的解析器、只有固定函数并有步数上限的表达式、逐组件检查的属性、文字形式，以及回答填进输入框的文字。写错只损失一个属性，不会损失整条回复。
- `@penguinharness/floe` 是内置插件，在每个 Project 里预装，新建 Agent 时默认勾选。它的 `floe` Skill 教 Agent 这门语言。同时装有 A2UI Skill 的 Agent 使用 Floe；A2UI 组件块照常可用。
- CLI 与消息渠道把界面块显示为文字：数字连同变化和来源，图表变成表格，提问变成编号选项。回复在终端里边接收边打印时，正文立即显示，界面块在关闭时显示。
- `Evolution` 是自进化运行的报告组件：前后得分、在另一道题上的检验、结果以及学到的内容。得分按智能体自己的版本（`v4`、`v5`）列出，未采用的版本写作「第 1 次尝试」。
