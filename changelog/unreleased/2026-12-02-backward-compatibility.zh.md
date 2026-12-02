# 本批次的向后兼容

- **Date:** 2026-12-02
- **Type:** process
- **Scope:** `core`, `server`, `web`, `amsp`
- **PR:** [#2028](https://github.com/Prism-Shadow/penguin-harness/pull/2028)

[English](2026-12-02-backward-compatibility.md)

[缓存写入与长上下文阶梯模型计价](2026-12-02-tiered-cache-pricing.zh.md)引入的向后兼容处理集中记录在这里。

## 三桶计价配置与历史用量记录

磁盘与滚动升级过程中存在三类旧格式数据：

- **`.project_config.toml` 中的三桶 `[models.pricing]` 表与旧版 `PUT /models` 请求体**（省略 `input`，包括仅填写 `output` 的单字段配置）：`parseModelPricing`（`packages/core/src/state/model-pricing.ts`）、`pricingDtoOf` 与 `setModels`（`library/project/src/project-config-service.ts`）、`platformPricing`（`library/model/src/platform-auth-service.ts`）以及 `parseRowPricing`（`packages/web/src/lib/model-grouping.ts`）在读取时将缺失的 `input` 按 `cache_write ?? 0` 解析而不改写磁盘文件；当三桶 `PUT /models` 请求未改动旧三项价格时，原样保留已存储的 `input` 与 `tiers`。
- **`web.db` 中迁移前的 `usage_records` 行**：迁移 `2026-12-02-usage-records-input` 新增 `input INTEGER NOT NULL DEFAULT 0` 且回滚为空操作，使既有记录读取为 `input = 0`，同时允许旧版二进制在滚动更新期间继续写入；`UsageRepo`（`library/observability/src/repos/usage.ts`）在阶梯 SQL 比较中也通过 `COALESCE(input, 0)` 兜底空值。
- **`.jsonl` Trace 归档与缓存分析结果中的历史 AMSP `/v1` `token_usage` 事件**（省略 `input`）：`RunCollector`（`packages/amsp/src/collect.ts`）、`resume.ts`（`packages/core/src/trace/resume.ts`）、`TraceService`（`library/trace/src/trace-service.ts`）与 Web 读取端均将缺失的 `input` 归一为 `0`。

## 生效范围

[#2028](https://github.com/Prism-Shadow/penguin-harness/pull/2028) 之前写入的所有 Project `.project_config.toml`、`web.db` 数据库与 `.jsonl` Trace 归档文件，以及跨版本远程机器模型同步。

## 用户需要做什么

无需操作。既有 Project 按原样继续运行；如需让旧构建初始化的预设模型切换为新版四桶目录费率与长上下文阶梯分档，可在**模型配置**中手动编辑价格或执行**恢复默认配置**。

## 何时移除

- **三桶 `.project_config.toml` 与 `PUT /models` 兜底分支**：保留到 1.0。待所有受支持的 Project 配置均包含 `input` 后，由准备 1.0 的人移除 `packages/core/src/state/model-pricing.ts`、`library/project/src/project-config-service.ts`、`library/model/src/platform-auth-service.ts` 与 `packages/web/src/lib/model-grouping.ts` 中的 `input === undefined` 兼容分支及相关测试。
- **Trace 归档中省略的 `TokenCounts.input` 与 `usage_records.input` 的 `DEFAULT 0`**：对 AMSP `/v1` 归档与历史 `web.db` 记录长期保留，历史归档不在原地改写。
