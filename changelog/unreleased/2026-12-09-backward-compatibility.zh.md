# 向后兼容：按模态细分之前记录的用量；只有三个标量的价格表；一次性迁移的预置价格；Penguin Go 条目保留模态价格

- **Date:** 2026-12-09
- **Type:** process
- **Scope:** `amsp`, `core`, `server`, `web`
- **PR:** [#2105](https://github.com/Prism-Shadow/penguin-harness/pull/2105)

[English](2026-12-09-backward-compatibility.md)

本批次兼容两种旧形态，来自[按模态统计用量与定价](2026-12-09-modality-usage.zh.md)，两者都按文本读取；另迁移一种：价格仍是上一版目录预置值的内置条目，一次性改写；并临时保留一种：平台不下发模态价时，Penguin Go 条目自己的模态价格。

## 1. 按模态细分之前记录的用量

### 兼容什么旧形态

`TokenCounts` 不带 `modalities` 的 `token_usage` 记录，以及新列 `modalities` 为 NULL 的 `usage_records` 行，即此次改动之前写下的全部 Trace 与用量行。两者都按全部是文本、没有按次计费的工具调用读取，费用与从前完全相同。这种读法同时也是今后的格式（纯文本记录不带 `modalities`），因此不做迁移。来自 0.6.0 之前 MMSP 服务端的用量中，某一档若是裸数字，也按同样数量的文本 Token 读取。

### 生效范围

AMSP 记录的读取与 `addTokenCounts`，core 的 `usageToTokenCounts` 与 ProjectModelRequest 用量，服务端的用量落库与计价，Trace 费用，以及 Web App 的实时估算。

### 用户需不需要动手

不需要。

### 何时可以移除

只有读取 MMSP 服务端裸数字用量这一处属于兼容代码：当所支持的 MMSP 服务端都不早于 0.6.0 时即可移除，最晚在 1.0。缺省 `modalities` 仍是纯文本格式，不移除。

## 2. 只有三个标量的价格表

### 兼容什么旧形态

只有 `cache_read`、`cache_write`、`output`，没有 `image` / `video` / `audio` / `tool` 子表的 `[models.pricing]`，出现在 `.project_config.toml` 和服务端的模型 DTO 中。三个标量按文本价读取，所有模态都按它计费，这正是这类条目一直以来的费用。文件不会被改写。

### 生效范围

服务端读取 `.project_config.toml` 价格（`pricingRatesOf`）、模型 API，以及模型库页面。

### 用户需不需要动手

不需要。旧价格已不符合 MMSP 0.6.0 计量方式的条目，只要用户没有改过价格，都会被迁移（见第 3 节）。

### 何时可以移除

没有需要移除的代码：没有子表的价格表就是纯文本格式。这条说明可在 1.0 时删去。

## 3. 仍是上一版目录预置值的价格

### 迁移什么旧形态

内置条目的 `[models.pricing]` 与上一版目录为它预置的完全相同（单位与三个价格，没有子表），且该条目的预置价格在本批次有变化。其中两类若保持原样会计错，因为 MMSP 0.6.0 现在会统计它们实际计费的量：

- **按次计费的搜索与抓取条目**（DeepSeek 与 TokenDance 的 `deepseek-search` / `deepseek-fetch`，Penguin Go 的搜索与抓取）。旧的 Token 价格已不符合它们的计量方式（按次而非按 Token），而且没有按次价格，这些请求的费用会是 0。
- **Seedream 条目。** 旧价格按每张图 4,096 个输出 Token 定价；现在一张图计为 1,000 个图像 Token，旧价格会少计约四倍。

其余条目（Gemini Omni、Flash-Lite、3 Flash 与 TTS，GPT Image，转写条目）补上目录现在给出的模态价格。上一版目录没有定价、至今也没有价格的内置条目（Gemini 图像与 TTS 条目、Nano Banana）同样在列。这些条目在应用启动时逐 Project 改为当前目录的价格（含子表），只做一次，条目的其他字段保持不变。用户改过的价格和自定义条目都不动。运行记入 web.db 的 `project_data_migrations` 台账，名为 `2026-12-10-modality-prices`，不会重复运行，之后设置的价格会保留；本版本新建的 Project 在创建时即记为已迁移。无法解析的文件或写入失败的 Project 会在下次启动时重试。

### 生效范围

服务端启动时（`ProjectConfigService.migrateStoredConfigs`、`seeded-price-migration.ts`）对数据根下的每个 Project 运行。只由 CLI 或 SDK 读取的文件，要到服务端下次启动时才迁移。

### 用户需不需要动手

不需要。想要回旧价格的用户在迁移之后重新设置即可，设置会保留。

### 何时可以移除

1.0 时由准备该版本的人移除：`library/project/src/seeded-price-migration.ts` 及其测试、它在 `ProjectConfigService` 中的调用与台账字段，以及服务端 `ProjectServiceProvider` 里记录它的那一行。

## 4. 平台不下发模态价时的 Penguin Go 条目（临时）

### 兼容什么旧形态

模型价格只有三项文本价的 Penguin Go 平台目录，即平台目前下发的形态。对这样的模型，授权与同步只改写条目的文本价，保留条目自己的 `image` / `video` / `audio` / `tool` 子表（例如目录预置或第 3 节写入的按次价格），比较时也按保留后的表比较。平台为某个模型下发了任一模态价时，该模型按设计整张采用平台的价格表。

### 生效范围

Penguin Go 的授权与同步模型（`platform-price-guard.ts`，由 `ProjectConfigService` 的平台价格表使用）。

### 用户需不需要动手

不需要。

### 何时可以移除

Penguin Go 平台下发模态价之后，最迟 1.0：`library/project/src/platform-price-guard.ts`、它在 `ProjectConfigService` 中的使用，以及验证「只有文本价的平台模型保留条目模态子表」的 platform-auth 测试。
