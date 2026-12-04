# 新增 WorldRouter 网关分组

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `model-catalog`, `ui`, `docs`
- **PR:** [#2023](https://github.com/Prism-Shadow/penguin-harness/pull/2023)

[English](2026-12-02-worldrouter-gateway.md)

[WorldRouter](https://router.worldclaw.ai) 作为一个用同一 API key 提供两种协议的网关加入了内置分组。与 OpenCode Go 分组一样，每个条目固定自己的协议：Claude 条目通过 `https://inference-api.worldrouter.ai` 走 MMSP 的 Anthropic Messages 客户端，其余条目通过预置 base URL `https://inference-api.worldrouter.ai/v1` 走 Chat Completions 客户端，因此无需新增客户端。与所有网关分组一样，它记录 `OPENAI_*` 这对变量但从不回退读取，因此 WorldRouter 条目需要自己的 key 或分组密钥。凡显示服务商图标之处，该分组都显示 WorldRouter 网站 logo 中的标志。

## 条目

上下文窗口与默认线路价格于 2026-12-02 读自公开的模型页面（`https://router.worldclaw.ai/models/<id>`，100 credits = 1 美元），按每百万 Token 美元存储。Claude 条目使用 `:value-lite` 线路后缀（同一模型的 0.55 倍线路）及该线路的价格。DeepSeek 条目记录高峰价并带上 `DEEPSEEK_OFF_PEAK`，与该网关公布的半价时段一致。

- `claude-opus-5-5:value-lite`（**Claude Opus 5.5**），Anthropic Messages，上下文窗口 1,000,000 Token，支持图片输入。
- `claude-sonnet-4-6:value-lite`（**Claude Sonnet 4.6**），Anthropic Messages，上下文窗口 1,000,000 Token，支持图片输入。
- `deepseek-v4-flash`（**DeepSeek V4 Flash**），Chat Completions，上下文窗口 1,000,000 Token，纯文本。
- `deepseek-v4-pro`（**DeepSeek V4 Pro**），Chat Completions，上下文窗口 1,000,000 Token，纯文本。
- `glm-5.3`（**GLM-5.3**），Chat Completions，上下文窗口 1,000,000 Token，纯文本。
- `kimi-k3`（**Kimi K3**），Chat Completions，上下文窗口 1,000,000 Token，纯文本。

## 既有 Project

预置条目在创建 Project 时复制进去，因此新建的 Project 立即带上该分组。既有 Project 可通过模型页的**同步新增模型**加入这些条目，同时写入各条目的端点与协议。
