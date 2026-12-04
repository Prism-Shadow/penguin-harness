# 按模型自动推导上下文压缩阈值

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `server`, `web`, `docs`, `ui-gallery`
- **PR:** [#2031](https://github.com/Prism-Shadow/penguin-harness/pull/2031), [#2001](https://github.com/Prism-Shadow/penguin-harness/pull/2001)
- **Issue:** [#1999](https://github.com/Prism-Shadow/penguin-harness/issues/1999)

[English](2026-12-02-model-compaction-threshold.md)

改为根据当前模型的上下文窗口自动推导每个 Session 的按大小压缩阈值，不再为新建 Agent 预置固定的 `256000` 阈值。

## 细节

- 初始化或重置 Agent 时不再向 `system_config.yaml` 写入 `compaction.max_context_length: 256000`，并更新**更新内核**在运行参数标签页未被改动时移除历史预置的 `256000` 与 `128000`，已手动修改的运行参数保持不变。
- 在 `packages/core` 中新增 `resolveCompactionThreshold`：未设置 `compaction.max_context_length` 时，阈值为 `min(256000, W - reserve(W))`，其中 `W` 是当前运行模型的窗口，并在每个压缩检查点从 `.project_config.toml` 重新读取；正数为手动阈值，上限为 `W - reserve(W)`；`<= 0` 关闭按大小压缩。
- 压缩检查使用的请求总量只取最近一次正常完成的请求，失败的尝试与压缩请求不再改变它，恢复会话后也是如此。
- `PUT /api/projects/:projectId/agents/:agentId/config` 支持传入 `compaction.maxContextLength: null` 删除 `max_context_length` 并恢复自动推导，`GET /api/sessions/:sessionId/context` 新增 `compactionThresholdMode`（`"automatic"`、`"manual"`、`"disabled"` 或 `null`）。
- 更新 Web 输入框上下文圆环、上下文构成面板、阈值调整弹窗、小窗口提示条、Agent 运行参数设置页、UI Gallery 模拟路由及中英文文档，统一展示与编辑自动和手动压缩阈值。
