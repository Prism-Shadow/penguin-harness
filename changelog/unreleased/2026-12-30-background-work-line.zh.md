# 对话中的后台工作折成一行

- **Date:** 2026-12-30
- **Type:** feat
- **Scope:** `packages/ui`, `library/session`, `packages/web`
- **PR:** [#2603](https://github.com/Prism-Shadow/penguin-harness/pull/2603)

[English](2026-12-30-background-work-line.md)

- 后台任务的回报、harness 注入的消息，以及它们引发的步骤接连出现、其间 Agent 没有对用户说话时，合成一行，例如「后台工作：已完成 6 步」。所有后台子 Agent、后台命令和钩子都适用。
- 这一行默认收起，展开后每一行与原来一样。计数原地增加，正在做的一步写在旁边。增加新行或载入更早的历史时，读者打开的内容保持打开。
- Agent 写的文字、失败或被停止的运行、失败的后台任务或子 Agent、审批、错误、记忆变更和没有连上的服务器都留在外面。
- 只有一行时不折叠，目标模式的各轮也不折叠。
- harness 注入的消息，标题由「由 harness 注入」改为「自动附加的说明」。
- 对话索引不再列出 Agent 没有回复的后台回报，轮次编号不变。
- 已载入的部分不足以填满视图时，对话自动载入更早的一页。
- `@prismshadow/penguin-ui` 新增 `ActivityStretch` 组件，展示在组件库的流式输出版面上。
