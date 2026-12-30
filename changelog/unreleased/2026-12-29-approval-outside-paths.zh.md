# 审批请求会指出通往工作区之外的路径

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `core`, `session`, `server`, `amsp`

[English](2026-12-29-approval-outside-paths.md)

审批请求现在会说明调用中的哪些路径通往 Session 工作区之外，判断时会跟随链接。

## 细节

- 服务器检查 `read_file`、`write_file`、`edit_file` 的路径，以及 `exec_command` 的 `workdir`。事件 `approval_request` 用 `outside` 给出通往外面的路径，`GET …/sessions/:sessionId/approvals` 列出的调用也一样。命令自身会触及什么不在检查范围内。
- 批准时会再检查一次。如果这期间某个路径变为通往外面，该调用不会运行，而是重新询问。
- `@prismshadow/amsp` 的客户端会回答重新询问的调用。别人已经回答，或提问的子 Agent 已被停止时，它不再等待回调。
- `@prismshadow/penguin-core/interfaces` 导出 `readToolRequest`、`visibleLines` 与 `commandLine`，完整给出调用的每个参数，并标出看不见的字符。
