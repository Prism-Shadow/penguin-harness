# 子 Agent 的 Session 采用派生它的 Session 的审批模式

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `server`, `docs`

[English](2026-12-22-subagent-approval-mode.md)

无论父 Session 用哪种模式，子 Agent 的 Session 都存成 `allow-all`。父 Session 运行它时，它的工具调用会向父 Session 询问；但在它里面运行 `penguin run`、直接向它发送任务，以及复制出的 Session，都会不经询问地执行所有工具调用。现在它采用父 Session 的审批模式，父 Session 之后的修改也对它生效。

## 细节

- 规则沿整条派生链生效：子 Agent 的子 Agent 同时跟随上面的两个 Session。
- 为子 Agent 的 Session 单独设的更严格的模式会保留，父 Session 运行它时也一样。比父 Session 更宽松的模式会以 `409` `approval_follows_parent` 拒绝。
- 组织会话、定时任务、工作台会话和 Agent API 会话的子 Agent 跟随各自的 Session，所以在 `allow-all` 下运行方式不变。
- 另一个 Session 向这样的子 Agent 发送任务，而它的调用需要有人批准时，`input_subagent` 会立即返回，并指出要在哪个 Session 作答。这个询问出现在子 Agent 自己的 Session 上，任何列表都不显示它，以前调用方会默默等待最多五分钟。
- 旧版本留下的子 Agent Session 也跟随其父 Session，见[向后兼容](2026-12-22-backward-compatibility.zh.md)。
