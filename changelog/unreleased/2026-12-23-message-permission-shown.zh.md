# 消息不会以比权限按钮所示更宽松的权限运行

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `server`, `web`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2388](https://github.com/Prism-Shadow/penguin-harness/pull/2388)

[English](2026-12-23-message-permission-shown.md)

改动还在保存时，权限按钮就已经显示新选的权限。如果这时发送消息，而改动最终没能保存，消息会按原来更宽松的权限运行。现在消息会带上按钮当时显示的权限，对话先收紧到至少这个程度，再开始运行。

审批模式和沙盒都包括在内，适用于新任务、排队、打断、目标，以及给正在运行的任务或子 Agent 的消息。另一个窗口在此期间放宽了权限时也一样。改动没能保存时，按钮显示对话实际的权限。在 API 中，它是 `POST /api/sessions/:sessionId/tasks`、`/steer` 与 `/subagents/:childSessionId/message` 的 `noLooserThan`。
