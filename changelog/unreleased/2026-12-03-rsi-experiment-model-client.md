# OpenAI-compatible experiment model client

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-experiment-model-client.zh.md)

Added an OpenAI-compatible chat client for the reference experiment drivers, configured by `RSI_EXPERIMENT_MODEL_URL`, `RSI_EXPERIMENT_MODEL_API_KEY`, `RSI_EXPERIMENT_MODEL`, and `RSI_EXPERIMENT_MODEL_TIMEOUT_MS`. It sends a system/user prompt, parses JSON content (including fenced JSON), and fails on non-2xx, non-JSON, or missing content.
