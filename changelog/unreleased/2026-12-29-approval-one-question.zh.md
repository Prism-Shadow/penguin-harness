# 审批只回答它所针对的那个问题

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `core`, `session`, `server`, `web`, `amsp`, `plugins/task-manager`, `plugins/use-bento-slides`

[English](2026-12-29-approval-one-question.md)

每个审批请求现在都有自己的 id，回答时会指明它。第二次按下，或来自另一个窗口的回答，都不会落到下一个问题上。

## 细节

- 在服务端 API 与 Agent API 中，回答审批时可带上请求的 `id`。不带 `id` 时，只要同一个 `tool_call_id` 下只提过一次请求，回答就会被接受，之后则返回 `409` `approval_ambiguous`。Web App、任务管理器、幻灯片工作台、终端和 `@prismshadow/amsp` 都会带上它。
- 旧版本的终端，以及仍打开着的旧版 Web App 页面，不会显示这个拒绝：请求会保持打开，直到在当前版本中回答。
- 子 Agent 转入后台，或父 Agent 不再等待它时，它的审批请求保持打开。同一个请求只向你提一次，更改审批模式也不会替你回答。
- 运行停止后，它留下的请求会在所有页面上关闭。新事件 `approval_closed` 会指明是哪一个，迟到的回答返回 `404`。后台子 Agent 的请求不受影响。
- 更改模型设置后，仍在工作的子 Agent 提出的请求可以照常回答；打开着的请求也不再推迟设置生效。
