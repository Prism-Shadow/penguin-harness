# 没有设置过压缩阈值时不再提示

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2340](https://github.com/Prism-Shadow/penguin-harness/pull/2340)

[English](2026-12-22-compaction-notice.md)

使用上下文窗口小于 256,000 Token 的模型时，每个对话的输入框上方都会提示压缩阈值的问题。现在只有你自己设置了阈值、而模型容纳不下时才会提示。提示里的按钮可以一键把设置改为合适的大小。这项设置对该 Agent 的所有对话生效：修改后会显示原值和新值，十秒内可以撤销。在上下文面板里修改阈值也一样。
