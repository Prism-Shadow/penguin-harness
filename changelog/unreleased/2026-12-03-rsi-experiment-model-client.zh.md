# OpenAI 兼容的实验模型客户端

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-server`

[English](2026-12-03-rsi-experiment-model-client.md)

为参考实验驱动新增 OpenAI 兼容 chat 客户端，通过 `RSI_EXPERIMENT_MODEL_URL`、`RSI_EXPERIMENT_MODEL_API_KEY`、`RSI_EXPERIMENT_MODEL` 与 `RSI_EXPERIMENT_MODEL_TIMEOUT_MS` 配置。它发送 system/user 提示，解析 JSON 内容（含 fenced JSON），并在非 2xx、非 JSON 或缺内容时失败。
