# 新增 TrustedRouter 网关分组

- **Date:** 2026-12-26
- **Type:** feature
- **Scope:** `model-catalog`, `core`, `ui`, `docs`, `plugins`
- **PR:** [#2549](https://github.com/Prism-Shadow/penguin-harness/pull/2549)

[English](2026-12-26-trustedrouter-gateway.md)

[TrustedRouter](https://trustedrouter.com/?utm_source=penguin-harness) 作为 OpenAI 兼容网关加入了内置分组，默认顺序排在 Runcrate 与 Z.AI 之间。其条目通过预置 base URL `https://api.trustedrouter.com/v1` 走 MMSP 通用的 Responses 客户端，与 OpenRouter 的对话条目相同。该分组接受手动添加的模型（分组标题栏的**添加模型**、`penguin config model add --provider trustedrouter`），添加的模型跟随分组的端点与协议。`penguin-config` 技能（`2026.12.26.1`）把 `trustedrouter` 列入可手动添加模型的分组。与所有网关分组一样，它需要条目自己的 key 或分组密钥，环境里的 `OPENAI_API_KEY` 不会发给它。服务商图标使用 TrustedRouter 网站图标中的标志，以单色显示。

## 条目

该分组预置了 21 个对话模型，来自 Anthropic、DeepSeek、Google、Meta、MiniMax、Mistral、Moonshot、OpenAI、Qwen、腾讯、xAI 和 Z.AI。模型 id、上下文窗口、输入模态与价格于 2026-12-26 读自该网关的公开目录 API（`GET https://api.trustedrouter.com/v1/models`，无需凭据）。API 没有公布缓存写入价，因此 `cache_write` 取输入价。价格随提示词长度上调的条目记录基础档。

## 应用归因

发往 `trustedrouter.com` 主机的请求带有 `HTTP-Referer: https://penguin.ooo/` 和 `X-Title: PenguinHarness`。指向 TrustedRouter 网站的链接带有 `utm_source=penguin-harness`。

## 既有 Project

新建的 Project 立即带上该分组。既有 Project 可通过模型页的**同步新增模型**加入这些条目，同时写入该分组的端点与协议。
