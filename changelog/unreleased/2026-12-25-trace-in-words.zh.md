# Trace 面板用文字说明每一步

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `library/trace`, `packages/kit`

[English](2026-12-25-trace-in-words.md)

Trace 面板里，一轮的每一步现在用你的语言命名，例如“模型回复”“执行命令”，不再把原始记录名放在标签里。工具调用、对它的审批和它的输出合并为一行，并显示运行用时；模型请求和它的 Token 用量、结束记录也合并为一行。图标使用上方时间线的颜色。`tool_call` 这样的记录名在展开后可以看到。一轮的数字集中放在时间线下方，每个都写明名称；收起的轮次显示提问内容、费用和用时。

失败、已停止、已拒绝、待审批或运行中的步骤，会在行上用图标和文字标明。每个打开的步骤都保留原始记录。

## 细节

- `TraceIcon` 新增 `kind`（1 到 7），`TraceCollapsibleTrigger` 新增 `matched`，`TimelineBar` 新增 `range` 样式，页面不再需要在组件外自己画这些状态。
- PenguinHarness 退出时中断的轮次，用时不再算上到下次启动之间的时间。
