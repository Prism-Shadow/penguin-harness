# 已归档的对话不再运行

- **Date:** 2026-12-27
- **Type:** feat
- **Scope:** `server`, `web`, `cli`, `library/session`, `library/platform`, `library/messaging`, `plugins/storage`, `plugins/task-manager`
- **PR:** [#2562](https://github.com/Prism-Shadow/penguin-harness/pull/2562)
- **Breaking:** archived Sessions refuse every start; archiving a Session at work needs `stop: true`

[English](2026-12-22-session-states.md)

Session 有三种状态：attached（由人或等待中的命令持有）、detached（自己运行）、archived（已收起，不会运行）。

## 归档

- 归档正在运行的对话时会先询问。确认后停止它的运行、子 Agent 与后台命令，拒绝待决的审批，丢弃排队的消息。
- 已归档的对话以 `409 session_archived` 拒绝发消息、设定目标、插话、重试、压缩、切换模型以及向它的子 Agent 发消息，Web App、CLI、Agent API 与 Workbench 一律如此。阅读、重命名、导出与分叉照常。
- 绑定到已归档对话的定时任务跳过触发，并在各处列表中写明原因。取消归档后从下一个时间点起重新触发，跳过的不补。
- 连到已归档对话的聊天应用会收到一条说明，告诉用户怎样继续。

## 后台对话

- **设置 › 后台对话**列出由程序打开的对话（`penguin run`、定时任务、Agent API、Workbench），运行时和结束后都在这里。它们此前列在**已归档对话**中；那一页现在只有用户归档的对话。
- 后台对话像普通对话一样打开，输入框上方有一行说明和**在侧栏显示**。页面上可以逐条或批量放进侧边栏、归档、删除。
- **存储空间**页的对话列表可按**左侧列表**、**后台**与**已归档**筛选。
- 设置弹窗左侧的页面列表加宽，**Background chats**、**Keyboard shortcuts** 等英文名称可以完整显示。

## API 与 CLI

- `SessionInfo` 带 `attachment`（`attached`、`detached`、`archived`）、`category`（`active`、`background`、`archived`）与 `heldBy`。变化以事件 `session_attachment` 宣告。
- `GET /api/sessions/:id/stream?hold=1&holder=<sessionId>` 在流打开期间持有该 Session。`penguin run` 与 `penguin session input` 持有它们等待的 Session。
- `GET /api/me/archived-sessions*` 接受 `list=background`，`POST /api/me/archived-sessions/archive` 批量归档。
- `penguin run` 在回答之前打印 `session <id>`。`penguin session ls -a` 标明每个 Session 是 `background` 还是 `archived`。

## 兼容性

- 磁盘上的内容不变：状态由已有的归档标记算出。已归档、却仍被机器人、定时任务或程序使用的对话会停止响应，直到取消归档。
- 对正在运行的 Session，`PATCH /api/sessions/:id {archived: true}` 与按工作区归档返回 `409 session_running`，除非请求体带 `stop: true`。
- `SessionInfo.archived`、`category=archived` 与 `GET /api/me/archived-sessions` 不再包含由程序打开的 Session，请改用 `category=background` 或 `list=background`。
- 版本较旧的机器：见[向后兼容](2026-12-22-session-states-backward-compatibility.zh.md)。
