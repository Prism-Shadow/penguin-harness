# CLI 按最近活跃发现会话，并排除内部会话

- **Date:** 2026-12-02
- **Type:** fix
- **Scope:** `cli`, `library/agent`, `library/cli`, `docs`
- **PR:** [#2026](https://github.com/Prism-Shadow/penguin-harness/pull/2026)
- **Issue:** [#2012](https://github.com/Prism-Shadow/penguin-harness/issues/2012)

[English](2026-12-02-cli-session-discovery-order.md)

CLI 改为按最近活跃而非创建时间选取和列出 Session，不再列出或选中 `subagent` 与 `company` Session，并在把参数当作片段之前先按完整 Session id 精确解析。

## 细节

- `listAgentSessions` 改为请求服务端的 `order=activity` 列表，并剔除 `subagent` 与 `company` Session。不带参数的 `penguin chat --resume`、`penguin session log`、`penguin session input` 以及 `penguin session rename` 的回退分支取其余 Session 中最近活跃的一个；已归档的 Session（如 `penguin run` 创建的）仍在其中。
- `penguin session ls` 按同一活跃顺序合并各 Agent 的行：`lastActiveAt` 降序，平局按 `sessionId` 降序，二者均按码点比较。
- `resolveSessionRef` 先返回 id 与参数完全一致的 Session，再做子串匹配，使导入的 `task-1` 在 `task-10` 并存时也能解析；空白参数按未找到处理。
- CLI 参考文档（`cli.en.md`、`cli.zh.md`）补充了活跃顺序、被排除的 Session 与精确 id 规则。
