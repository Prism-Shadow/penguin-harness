# 接口拒绝 `max_completion_tokens` 时改用 `max_tokens` 重发

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `core`

[English](2026-12-28-output-limit-field-fallback.md)

有些 OpenAI 兼容接口会拒绝输出上限字段 `max_completion_tokens`，这些接口上的模型现在可以正常回复：请求会自动重发一次，上限不变，字段改为 `max_tokens`，无需任何设置。

## 细节

- 只有 HTTP 400 明确说明该字段未知、不受支持，或不能与 `max_tokens` 同时设置（部分网关会自行添加后者）时才会重发。其他错误照旧显示。
- 重发成功后，在应用重启之前，发往同一地址、同一模型的请求直接使用 `max_tokens`。
- 如果重发也失败，显示的是第二次的错误。
- 适用于对话、连接测试和插件的模型请求，涵盖 OpenAI Chat、vLLM 和 Moonshot 协议。接受 `max_completion_tokens` 的接口收到的仍是与之前相同的一次请求。
