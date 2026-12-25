# 消息不会以比权限按钮所示更宽松的权限运行

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `server`, `web`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2388](https://github.com/Prism-Shadow/penguin-harness/pull/2388)

[English](2026-12-23-message-permission-shown.md)

改动还在保存时，权限按钮就已经显示新选的权限。如果这时按下回车，而改动最终没能保存，这条消息会按原来更宽松的权限运行。现在消息会带上按钮当时显示的权限，对话先收紧到这个程度，再开始运行。

## 细节

- 审批模式和沙盒都包括在内，各种发送方式也都包括在内：新任务、排队、打断、目标、给正在运行的任务插话，以及给子 Agent 的消息。用 `/agent` 或 `/model` 开始的对话也采用按钮显示的权限。
- 另一个窗口在此期间放宽了对话的权限时也一样：保留两者中更严格的一个。
- 改动及时保存时，消息原本就会按新权限运行。
- 改动没能保存时，按钮显示对话实际的权限。
- API：`POST /api/sessions/:sessionId/tasks`、`/steer` 与 `/subagents/:childSessionId/message` 的请求体新增 `noLooserThan`。
