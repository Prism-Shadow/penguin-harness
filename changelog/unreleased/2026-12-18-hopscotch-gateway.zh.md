# 新增 Hopscotch 网关分组

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `model-catalog`, `web`, `cli`, `docs`, `plugins`

[English](2026-12-18-hopscotch-gateway.md)

[Hopscotch](https://docs.hopscotchlabs.ai/integrations/overview) 作为 OpenAI 兼容的 LLM 路由网关加入了内置分组，默认顺序排在 Runcrate 与 Z.AI 之间。其条目通过预置 base URL `https://api.hopscotchlabs.ai/v1` 走 MMSP 通用的 Chat Completions 客户端，与 Runcrate、Atlas Cloud 和 SiliconFlow 网关分组同路，因此无需新增客户端。与 Runcrate 一样，该分组固定 `openai-chat` 协议并接受手动添加的模型（分组头的**添加模型**、`penguin config model add --provider hopscotch`），添加的模型跟随分组的端点与协议：该网关提供的模型远多于目录预置的条目，每个模型都使用固定的 `provider/model` id。`penguin-config` 技能（`2026.12.18.1`）把 `hopscotch` 列入可手动添加模型的分组。与所有网关分组一样，它记录 `OPENAI_*` 这对变量但从不回退读取，因此 Hopscotch 条目需要自己的 key 或分组密钥。

## 条目

模型 id、上下文窗口、输入模态与价格于 2026-12-18 读自该网关的目录 API（`GET https://api.hopscotchlabs.ai/v1/models`，需要 key）。其价格以千分之一美元每百万 Token 计，条目按每百万 Token 存储。API 标明缓存价格不单独计价时，该价格档取输入价。

- `z-ai/glm-5.3`（**GLM-5.3**），上下文窗口 1,000,000 Token，纯文本。
- `z-ai/glm-5.3-flash`（**GLM 5.3 Flash**），上下文窗口 262,144 Token，此处按纯文本处理（API 将图片能力标为未知）。

## 既有 Project

预置条目在创建 Project 时复制进去，因此新建的 Project 立即带上该分组。既有 Project 可通过模型页的**同步新增模型**加入这些条目，同时写入该分组的端点与协议。
