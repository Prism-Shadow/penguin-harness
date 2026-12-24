# 子 Agent 启动更快，启动期间也能收消息

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `docs`
- **PR:** [#2370](https://github.com/Prism-Shadow/penguin-harness/pull/2370)

[English](2026-12-22-subagent-start.md)

- 创建 Session、恢复 Session 和启动子 Agent 的耗时不到此前的一半。每次开启模型上下文仍会读取 Agent State 的文件，因此改动在下一个上下文和下一个子 Agent 中生效。文本没有变化的 `system_config.yaml` 和 `SKILL.md` 不再重复解析，互不依赖的文件并行读取，组装提示词时不再读取 Skill 图标。
- 向仍在启动的子 Agent（例如正在连接 MCP Server）发消息，现在会在它的第一步之后送达。此前 `input_subagent` 会失败并要求模型先轮询，智能体面板则提示该子 Agent 正忙。恰在子 Agent 结束工作时到达的消息，现在会在同一轮内继续执行，这一轮仍只回报一次。如果子 Agent 在它的模型收到这样的消息之前就失败，失败说明会列出这条消息；如果这一轮是用户从面板发起的，这条消息则会开启下一轮。
- 恢复的子 Agent 与启动时拥有相同的工具。此前它恢复后会多出 `run_subagent` 和 `input_subagent`，可以再启动自己的子 Agent。
- 子 Agent 所属的 Agent 已被删除时，恢复会失败，不再重新创建该 Agent 的目录。
- 8 个子 Agent 名额全部占用时，新的子 Agent 会占用最久未使用的空闲子 Agent 的名额。此前占用的是最早启动的那一个，即使它刚刚收到过消息。
