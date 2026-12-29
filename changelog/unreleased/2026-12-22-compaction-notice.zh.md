# 没有设置过压缩阈值时不再提示

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2340](https://github.com/Prism-Shadow/penguin-harness/pull/2340)

[English](2026-12-22-compaction-notice.md)

使用上下文窗口小于 256,000 Token 的模型（例如 200K 的模型）时，即使从未改过 Agent 设置，每个对话的输入框上方以前都会提示调低压缩阈值。现在只有你自己设置了阈值、而模型容纳不下时才会提示。

## 细节

- 提示会说明压缩的作用、你设置的开始大小，以及当前模型实际开始压缩的大小。
- 提示里的按钮可以一键把设置改为该大小，不再需要打开 Agent 设置。这项设置对该 Agent 的所有对话生效，修改后会显示原值和新值，十秒内可以撤销。在上下文面板里修改阈值也一样。
- 0.2.4 之前创建的 Agent 阈值为 128,000，在更小的模型上也不再提示。
