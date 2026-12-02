# 缓存写入与长上下文阶梯模型计价

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `model-catalog`, `server`, `web`, `docs`
- **PR:** [#2028](https://github.com/Prism-Shadow/penguin-harness/pull/2028)
- **Issue:** [#1960](https://github.com/Prism-Shadow/penguin-harness/issues/1960)

[English](2026-12-02-tiered-cache-pricing.md)

在 Token 计量与模型计价中将未缓存普通输入与缓存写入拆分为独立分桶，新增整单匹配的长上下文提示词阶梯费率，并将未缓存输入纳入缓存命中率分母（实现 [#1981](https://github.com/Prism-Shadow/penguin-harness/pull/1981) 中的 PRFC-0041）。旧配置文件、数据库记录与 Trace 归档的读取兼容记录见[向后兼容说明](2026-12-02-backward-compatibility.zh.md)。

## 细节

- 在 AMSP `/v1` `TokenCounts`、`usage_records`（迁移 `2026-12-02-usage-records-input`）、Trace 轮次与文件汇总、成本中心查询、任务管理器会话树以及四段式 Token 图表（四套内置主题新增 `--ui-chart-input`）中新增 `input`，与 `cache_read`、`cache_write`、`output` 并列统计。
- 为 `[models.pricing]` 新增 `input`、可选 `cache_write`（省略时在命中的档位内继承 `input`）以及阈值严格递增的 `[[models.pricing.tiers]]`（`above_prompt_tokens`），并为 `penguin config model add` 新增 `--price-input`。
- 按单次 LLM 请求尝试自身的提示词总量匹配阶梯档位（`promptTokens > above_prompt_tokens`），再跨重试、单轮多次请求、上下文压缩、子 Agent、会话与日期桶累加美元成本。
- 在 Web、Trace 与成本中心统一按 `cache_read / ((input ?? 0) + cache_read + cache_write)` 计算缓存命中率，仅当提示词总 Token 数为 0 时显示为空。
- 为内置模型目录补齐有独立写入加价渠道的 5 分钟 `cache_write` 费率与长上下文预设模型的 `tiers`（覆盖 `openai`、`anthropic`、`google`、`qwen-pay-as-you-go`、`minimax`、`openrouter`、`opencode-go`、`penguin-go`），并在模型配置弹窗中支持按需展开可选的**缓存写入价格**与**添加长上下文分档**。
