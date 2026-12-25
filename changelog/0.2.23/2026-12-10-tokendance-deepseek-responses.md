# TokenDance DeepSeek presets keep their thinking

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `model-catalog`
- **PR:** [#2127](https://github.com/Prism-Shadow/penguin-harness/pull/2127)

[中文版](2026-12-10-tokendance-deepseek-responses.zh.md)

The TokenDance presets `deepseek-v4.1-flash` and `deepseek-v4-flash-0731` switch client from `deepseek-official` to `openai-responses`. They stay on the gateway's Responses path, with the same price, context window and vision flag. That path is OpenAI-shaped: it streams DeepSeek's chain of thought on the summary channel (`response.reasoning_summary_text.delta`), and MMSP 0.5.13's `deepseek-official` dropped it. With that client, a reply kept no thinking, the next request sent none back, and the Web App showed no thinking while the model reasoned. Under `openai-responses`, the thinking streams, is stored in the Trace, and goes back on the next request with its `encrypted_content`. The thinking level still reaches the model as `reasoning.effort`.

New Projects and **Restore defaults** get the new client. A Project that already lists these rows keeps `client_type = "deepseek-official"`. It keeps its thinking once the harness ships an MMSP release in which `deepseek-official` also reads the summary channel ([model-message-stream-protocol #373](https://github.com/Prism-Shadow/model-message-stream-protocol/pull/373)).
