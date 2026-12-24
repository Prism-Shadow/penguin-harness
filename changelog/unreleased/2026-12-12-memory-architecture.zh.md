# Agent 如何组织记忆的设计草案

- **Date:** 2026-12-12
- **Type:** process
- **Scope:** `dcox`
- **PR:** [#2180](https://github.com/Prism-Shadow/penguin-harness/pull/2180)

[English](2026-12-12-memory-architecture.md)

[设计草案](../../dcox/memory.md)对比了 Claude Code 和 Codex CLI 的记忆机制，说明了 Agent 如何组织自己的 Markdown 笔记、在后台回顾已完成的任务，并向公司手册提交修改建议。

草案给出了一套通用默认提示词，区分了宿主强制执行的规则和各个 Agent 可以补充的岗位说明。

[配套草案](../../dcox/agent-memory-rsi.md)说明了如何跨会话验证 Agent 的记忆策略改动，以及如何在撤销改动时保留后来新增的笔记。
