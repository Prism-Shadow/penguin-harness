# 按模型自动推导上下文压缩阈值

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `server`, `web`, `docs`, `ui-gallery`
- **PR:** [#2031](https://github.com/Prism-Shadow/penguin-harness/pull/2031), [#2001](https://github.com/Prism-Shadow/penguin-harness/pull/2001)
- **Issue:** [#1999](https://github.com/Prism-Shadow/penguin-harness/issues/1999)

[English](2026-12-02-model-compaction-threshold.md)

改为根据当前模型的上下文窗口与超长上下文分段计价自动推导每个 Session 的按大小压缩阈值，不再为新建 Agent 预置固定的 `256000` 阈值。

## 细节

- 初始化或重置 Agent 时不再向 `system_config.yaml` 写入 `compaction.max_context_length: 256000`，并更新**更新内核**在运行参数标签页未被改动时移除历史预置的 `256000` 与 `128000`，已手动修改的运行参数保持不变。
- 在 `packages/core` 中新增 `resolveCompactionThreshold`、`classifyCompactionPricing` 与 `firstContextSurchargeBoundary`：未设置 `compaction.max_context_length` 时，取模型上下文窗口与首个有效分段加价边界中的较小值并扣除压缩预留空间作为阈值；磁盘上尚未升级的旧版三桶模型价格条目继续保留 `256000` 上限。
- `PUT /api/projects/:projectId/agents/:agentId/config` 支持传入 `compaction.maxContextLength: null` 删除 `max_context_length` 并恢复自动推导，`GET /api/sessions/:sessionId/context` 新增 `compactionThresholdMode`（`"automatic"`、`"manual"`、`"disabled"` 或 `null`）。
- 更新 Web 输入框上下文圆环、上下文构成面板、阈值调整弹窗、小窗口提示条、Agent 运行参数设置页、UI Gallery 模拟路由及中英文文档，统一展示与编辑自动和手动压缩阈值。
