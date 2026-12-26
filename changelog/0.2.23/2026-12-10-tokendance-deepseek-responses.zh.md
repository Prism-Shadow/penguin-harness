# TokenDance 的 DeepSeek 预设保留思考内容

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `model-catalog`
- **PR:** [#2127](https://github.com/Prism-Shadow/penguin-harness/pull/2127)

[English](2026-12-10-tokendance-deepseek-responses.md)

TokenDance 预设 `deepseek-v4.1-flash` 与 `deepseek-v4-flash-0731` 的客户端由 `deepseek-official` 改为 `openai-responses`。它们仍走网关的 Responses 路径，价格、上下文窗口与视觉标记不变。该路径是 OpenAI 形态：DeepSeek 的思维链在 summary 通道（`response.reasoning_summary_text.delta`）上流式输出，而 MMSP 0.5.13 的 `deepseek-official` 会丢弃它。用这个客户端时，回复不保留思考，下一次请求也不回传思考，模型推理期间 Web App 也不显示思考。改用 `openai-responses` 后，思考会流式显示、写入 Trace，并在下一次请求中连同 `encrypted_content` 一起回传。思考等级仍以 `reasoning.effort` 传给模型。

新建 Project 与「恢复默认」会使用新客户端。已列出这些条目的 Project 保留 `client_type = "deepseek-official"`；等 harness 升级到 `deepseek-official` 也读取 summary 通道的 MMSP 版本（[model-message-stream-protocol #373](https://github.com/Prism-Shadow/model-message-stream-protocol/pull/373)）后，这些 Project 也会保留思考。
