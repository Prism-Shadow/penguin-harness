# 可配置的上下文压缩流水线

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `server`, `cli`, `web`, `docs`
- **PR:** [#2029](https://github.com/Prism-Shadow/penguin-harness/pull/2029)
- **Issue:** [#2017](https://github.com/Prism-Shadow/penguin-harness/issues/2017)

[English](2026-12-02-configurable-compaction-pipeline.md)

上下文压缩新增可配置的多阶段流水线（`compaction.steps`）、冷缓存空闲工具输出遮蔽（`compaction.pre_turn.mask_observations`）、轮末预算触发比例（`compaction.post_turn_ratio`）、连续失败熔断器（`compaction.max_consecutive_failures`）以及带焦点的手动压缩（`/compact [focus]`），落地 [#2018](https://github.com/Prism-Shadow/penguin-harness/pull/2018) 的设计，同时将既有扁平 `compaction` 配置原样编译为兼容流水线。

## 流水线配置与校验

- 在 `@prismshadow/penguin-core` 中新增 `compileCompactionPipeline` 与 `validateCompactionConfig`，校验四阶段单调顺序（`keep_tail` / `mask_observations` → `summarize` → `restore_state` → `handoff_fallback`）、`handoff_fallback.mode: "discard"` 独立单步约束，以及 `mode` 与 `steps` 冲突拒绝规则。
- 更新 `@prismshadow/penguin-library-agent` 的配置保存与局部 `PUT` 合并逻辑：局部更新扁平字段时保留磁盘上的 `steps` 与 `pre_turn`，支持通过 `null` 删除可选流水线字段，保存 `steps` 时清理预置的冗余 `mode` 键，对非法流水线返回 HTTP `400`，并在磁盘手工编辑校验失败时保留上一次生效的已编译流水线。

## 压缩原语与冷缓存遮蔽

- 实现 `mask_observations`：支持带来源前缀的槽位追踪（`local:<k>:*` 与 `<shard>:<k>:*`）、图片剥离、同轮连续读取纪元内经内容校验的 `dedupe_file_reads`，以及受 `idle_minutes >= 5` 与 `min_savings_tokens` 门控、在调用 `setHistory` 前先持久化 `request_begin` 的冷缓存 `pre_turn.mask_observations`。
- 实现基于工具闭合规范轮次的 `keep_tail`：通过零拷贝跨分片 `Retained context slice:` 尾注（最多引用 4 个前驱分片）保留近期轮次，保证角色严格交替并完成跨模型消息投影。
- 扩展 `summarize`：支持独立摘要模型（`summarize.model: { provider, model_id }`）并在 `UsageRecorder` 与 `TraceService` 中按辅助模型单独计费，支持剥离外层 `[analysis]` / `<analysis>` 块（`strip_analysis`）、临时隔离客户端上的 `overflow_trim_head` 退避重试，以及最长 4,000 字符的 `/compact [focus]`。
- 实现 `restore_state`（`recent_user_messages_tokens`、`recent_files`、`scratchpad_files` 与 `running_background_tasks`）：通过基于打开文件描述符校验的受限 `ToolFs` 读取恢复文件与暂存目录，严格执行 `denyAll`、`readDisabled`、`maskPaths`、符号链接与命名管道拦截，以及针对 `.project_config.toml` 和 `.vault.toml` 的大小写无关路径与 `(dev, ino)` 硬链接排除。
- 新增 `handoff_fallback`：为零 LLM 流水线提供非警告态开场文本，使用双射转义的 `[Carried user request]` 块保存未答复用户输入（导出归档时按 Agent vault 脱敏），并加入首轮迭代预算裁剪与 `max_consecutive_failures` 连续失败熔断器。

## 恢复、Trace、CLI 与 Web

- 更新 `Writer`、`resumeTrace`、`.closure.json` 与 `.compaction-state` 旁路检查点、`buildContextBreakdown`、`forkSessionTrace` 及 `importTraceFile`，支持跨分片保留切片的确定性崩溃重放、会话分叉时重写分片指针而不改动已恢复的工作区文件正文，并在单文件导入时剥离悬空的前驱遮蔽槽位。
- 新增 `Session.compact({ focus })`、`POST /api/sessions/:sessionId/compact` 的 `focus` 请求体、CLI `/compact [focus]`、Web `/compact [focus]` 补全与非警告态压缩横幅展示，并同步更新 `packages/docs/content/` 下的中英双语文档。
