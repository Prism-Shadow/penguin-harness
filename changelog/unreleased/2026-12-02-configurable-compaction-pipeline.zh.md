# 会话压缩策略、触发钩子与 CLI 干跑预览

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `amsp`, `core`, `server`, `cli`, `web`, `docs`
- **PR:** [#2029](https://github.com/Prism-Shadow/penguin-harness/pull/2029)
- **Issue:** [#2017](https://github.com/Prism-Shadow/penguin-harness/issues/2017)

[English](2026-12-02-configurable-compaction-pipeline.md)

实现了 [#2018](https://github.com/Prism-Shadow/penguin-harness/pull/2018) 设计的两层扁平压缩策略、固定四阶段压缩流水线、自定义压缩触发钩子、HTTP 预览与排队接口，以及 CLI 策略管理与干跑命令。

## 两层策略与严格写入 / 宽容读取

- 在 `@prismshadow/penguin-core` 中新增覆盖 `.project_config.toml`（`[compaction]`）与 `agent_state/system_config.yaml`（`compaction`）的扁平压缩策略解析，每个字段与子字段按「Agent 覆盖 > Project 默认 > 内置模型感知默认值」独立生效。
- 新增模型感知自动阈值（`max_context_length: "auto"`）、`post_turn_ratio`、`max_session_turns`、`max_consecutive_failures`、`prune_tool_outputs`、`retain_tokens`、`summarize_model` 与 `restore_state`；新建 Project 与 Agent 默认省略 `compaction` 块，并将 `kernel_version` 推进至 `2026-12-28`，使内核更新自动清理未改动过的旧预置块。
- 写入路径（`penguin config compaction set`、`PUT /api/projects/:projectId/compaction`、Agent 配置 `PUT`）执行严格校验（返回 `400` / 退出码 `1`）；运行时读取、`show` 与 `--dry-run` 执行不回写磁盘的逐字段宽容解析并输出警告。

## 四阶段流水线、触发钩子与持久化分片轮转

- 在 `@prismshadow/penguin-core` 中实现固定四阶段压缩流水线：阶段 1 预先拟合 `retain_tokens` 并执行确定性 `prune_tool_outputs` 与 `read_file` 去重（自动压力触发且裁剪后预估上下文降到 `<= floor(0.75 * active_trigger)` 且低于窗口上限时跳过阶段 2 模型摘要）；阶段 2 支持单次调用的 `summarize_model` 与活跃模型回退、切换模型热前缀摘要保留及隔离头部裁剪重试；阶段 3 的 `restore_state` 仅在允许无人值守读取时读盘，并排除 `.project_config.toml`、`.vault.toml`、`agent_state`、`.env*` 与 `maskPaths`；阶段 4 在写出 `compaction_end(status: "completed")` 前将裁剪后的开篇文本与保留轮次持久化写入关闭分片。
- 在 `hooks.json` 中新增 `compaction` 钩子，为 `stop` 钩子补充 `compact` / `compact_focus` 与上下文指标，加入 `session_turns === 0` 循环保护、子 Agent 排除与 `discard` 模式下的自然 Task 边界延迟；在 `@prismshadow/amsp` 中增量扩展 `"compaction"` 钩子、`"compact"` 决策、`"hook"` 压缩原因以及 `request_begin` 的 `provider`、`model_id` 与 `isolated` 字段。
- 尚未得到回答的消息会跨越每次压缩、切换模型与重启保留下来：它要么交给撰写摘要的模型，要么在下一段开篇之后重新发送，并在 Trace 的开篇中写明。其中的图片与音频一并带上，请求被停止或失败之后也是如此；切换模型只带文本。开篇只带当前的工作状态，也只在确实跳过摘要时才说明跳过。
- 压缩、切换模型或以不同工具重启后，若轮次之前的内容已改变，则对经 Anthropic Messages API 访问的 Claude 模型去除其中的思考内容，因为这些模型会拒收；文本与工具调用保留。在停止、请求失败或回答被截断之后重启，随后作答的那一轮现在会与之前一字不差地发送，其思考内容与提示词缓存因此保持有效；此前 Claude 模型会拒绝下一条消息，对话只能从交接说明继续。若仍遇到这种拒绝，请求会去掉先前的思考内容再发送一次。
- 估算不再结束运行：看起来过大的输入会先压缩上下文，然后照常发出，由供应商判断能否放下。上下文大小取供应商上次回报的总数，且不计思考签名的字符。`max_context_length: -1` 时，上下文不会因为大小自行压缩；`max_session_turns`、钩子与 `/compact` 仍会触发压缩。
- `stop` 钩子改为只在由人或服务器运行的 Session 中执行：子 Agent 的 Session 此前会执行，现在不再执行。
- 为 `compaction_end` 新增 `summarize_model_failure`：`summarize_model` 没能写出摘要时，聊天里的压缩行与 CLI 会写明是哪个模型、原因是什么。
- 更新 `TraceService`，在多片读取时仅当源记录存在于前驱分片时抑制重复的保留轮次，同时保留单分片独立重放能力。

## 服务端 API、CLI、Web 与文档

- 新增 `GET / PUT / DELETE /api/projects/:projectId/compaction`（纯只读 `GET`，零回写、零 `api_key` 暴露），为 `POST /api/sessions/:sessionId/compact` 增加 `whenBusy: "reject" | "queue"`，并新增零模型调用、零磁盘写入、受沙盒门控执行 `compaction` 钩子的 `POST /api/sessions/:sessionId/compact/preview`。
- 新增 `penguin config compaction show | set | reset`（服务端可达时经由 HTTP API 读写，且绝不从 `PENGUIN_AGENT_ID` 推断 `--agent-id`）与 `penguin session compact [session_id] [--focus <text>] [--dry-run]`，并在 CLI 聊天与 Web 中支持 `/compact [focus]`。修改 Project 策略后，会列出另有取值的每个 Agent 以及清除该取值的命令。
- 更新 Web 上下文阈值计算以兼容 `"auto"` 阈值，并同步更新 `packages/docs/content/` 中的中英双语文档。
