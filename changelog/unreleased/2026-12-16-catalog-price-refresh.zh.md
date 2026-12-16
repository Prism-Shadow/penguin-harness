# 模型目录：重读 OpenRouter 与 TokenDance 已漂移的价格

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `library/model`
- **PR:** [#2265](https://github.com/Prism-Shadow/penguin-harness/pull/2265)

[English](2026-12-16-catalog-price-refresh.md)

17 个 OpenRouter 预置条目与 TokenDance 的 `ling-3.1-flash` 现在记录的是网关 2026-12-16 实际计费的价格，每行注释都写明了来源。预置价格只在添加模型条目时作为初值写入，已在 Project 中的条目保留原价，需要时可在模型对话框中修改。

## 细节

- OpenRouter：价格已漂移的 15 行从 models API 与逐模型的 endpoints API 重新读取，按 models API 所报价的那个端点的计费价记录。这 15 行是：`deepseek/deepseek-v4.1-flash`、`-v4.1-flash-1017`、`-v4-flash-0731`、`-v4-flash`、`-v4-flash-vision-exp`、`-v4-pro-0813`、`-v4-pro`，`moonshotai/kimi-k3`、`kimi-k2.6`，`qwen/qwen3.8-27b`、`qwen3.6-35b-a3b`，`thinkingmachines/inkling`，以及 `z-ai/glm-5.3`、`glm-5.3-flash`、`glm-5.2`。
- 已结束的 OpenRouter 优惠：`openai/gpt-5.6-sol` 恢复 $5 / $30 原价；`google/gemini-4-argon` 不再带 50% 首发折扣。
- OpenRouter 的 `deepseek-v4.1-flash` 与 `-1017` 两行不再声明 DeepSeek 的错峰计费：此前按该计费的 DeepSeek 自有端点已不再为这两个模型列出。
- TokenDance `ling-3.1-flash` 记录 ¥0.4 / 2 / 6（缓存命中 / 输入 / 输出）的参考原价与 75% 折扣，计费为 ¥0.1 / 0.5 / 1.5，与 TokenDance 门户一致。
