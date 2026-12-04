# CLI 会话发现改为按最近活跃排序、排除内部会话并优先匹配精确会话 ID

- **Date:** 2026-12-02
- **Type:** fix
- **Scope:** `cli`, `server`
- **PR:** [#2026](https://github.com/Prism-Shadow/penguin-harness/pull/2026)
- **Issue:** [#2012](https://github.com/Prism-Shadow/penguin-harness/issues/2012)

[English](2026-12-02-cli-session-discovery-order.md)

CLI 最近会话默认选择（`penguin chat --resume`、无参的 `penguin session log` 与 `input`，以及未设置 `PENGUIN_SESSION_ID` 时 `penguin session rename` 的回退分支）从按创建时间排序改为按最近活跃时间排序，与 `penguin session ls` 共享确定性的 `sessionId` 平局决胜规则，剔除了内部 `subagent` 与 `company` 会话，并在解析会话引用时对精确 `sessionId` 匹配先行短路返回。

## 细节

- 更新 `listAgentSessions` 请求 `order=activity`、默认过滤 `subagent` 与 `company` 会话，并通过 `compareSessionActivityDesc` 按解析后的 `lastActiveAt` 时刻降序（保留亚毫秒小数精度）、再按 Unicode 码点以 `sessionId` 降序决胜排序，统一用于 `penguin session ls`、`penguin chat --resume`、无参的 `penguin session log` 与 `penguin session input`，以及 `penguin session rename` 的最近会话回退分支。
- 在 `penguin session ls -a` 与默认最近会话选择中保留 `penguin run` 创建的 `cli` 会话，同时在默认列表与 `-a` 列表中均排除 `subagent` 和 `company` 会话，并在全项目 `penguin session ls` 与引用解析遍历途中跳过已删除的 Agent（`404 agent_not_found`）。
- 更新 `resolveSessionRef` 先行拒绝空白引用、在所选宿主机项目范围内将 `id/<payload>` 解析为解码后的精确 `sessionId` 并将 `frag/<payload>` 作为安全的子串片段匹配，同时在退回子串片段匹配前直接返回精确匹配的 `sessionId`（例如与 `task-10` 并存的导入会话 `task-1`）；`shortSessionId` 仅缩短标准格式会话 ID，`[still running]` 与 `chat --resume` 提示在需要时输出纯 ASCII 编码的 `id/<payload>` 或 `frag/<payload>` 引用及已校验的 `--project-id` / `--agent-id` / 规范化 `--server` 参数，`session rename` 与 `session input` 拒绝重复传入 `-t` / `-m`，且 `penguin session ls` 将以 `-` 开头或含空白字符的 ID 格式化为 `id/<payload>` 并在片段冲突或指定 `--agent-id` 时打印完整会话 ID。
