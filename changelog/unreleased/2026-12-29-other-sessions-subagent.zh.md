# 发往另一个 Session 的子 Agent 的工作，发送方会得知结果

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `core`, `platform`, `docs`

[English](2026-12-29-other-sessions-subagent.md)

Agent 可以向另一个 Session 的子 Agent 发送提示。如果那一轮在调用返回后仍在继续，过去发送方无从得知结果。现在发送方会收到与自己的子 Agent 相同的报告，并附上回答。

## 细节

- 被其他人停止的一轮会报告为已停止。发送方自己停止的不再报告。
- 该子 Agent 的工具调用等待人工审批时，`input_subagent` 立即返回，并指明应在哪个 Session 中回答。过去调用方会默默等待，最长五分钟。
- `penguin run` 这样的一次性运行不会等待这样的一轮，因为那个子 Agent 也可能反过来在等它。
