# 向后兼容：按模态细分之前记录的用量；只有三个标量的价格表

- **Date:** 2026-12-09
- **Type:** process
- **Scope:** `amsp`, `core`, `server`, `web`
- **PR:** [#2105](https://github.com/Prism-Shadow/penguin-harness/pull/2105)

[English](2026-12-09-backward-compatibility.md)

本批次兼容两种旧形态，来自[按模态统计用量与定价](2026-12-09-modality-usage.zh.md)。两者都按文本读取，不改写磁盘上的任何内容。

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

旧版本写下的两类条目在恢复价格之前计费会不同，因为 MMSP 0.6.0 现在会统计它们实际计费的量：

- **按次计费的搜索与抓取条目**（DeepSeek 与 TokenDance 的 `deepseek-search` / `deepseek-fetch`，Penguin Go 的搜索与抓取）。旧的 Token 价格已不符合它们的计量方式（按次而非按 Token），而且没有按次价格，所以这些请求的费用为 0。
- **Seedream 条目。** 旧价格按每张图 4,096 个输出 Token 定价；现在一张图计为 1,000 个图像 Token，旧价格会少计约四倍。

### 生效范围

服务端读取 `.project_config.toml` 价格（`pricingRatesOf`）、模型 API，以及模型库页面。

### 用户需不需要动手

上述条目：在模型库页面点**恢复默认**（或在**按模态定价**里填写按次价格）。其他条目无需操作。

### 何时可以移除

没有需要移除的代码：没有子表的价格表就是纯文本格式。这条说明可在 1.0 时删去。
