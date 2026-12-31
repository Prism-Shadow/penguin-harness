# 只认识 `max_tokens` 的端点也能正常回答

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[English](2026-12-29-output-limit-field.md)

有些兼容 OpenAI 的端点不接受 `max_completion_tokens` 字段，或会自行附加 `max_tokens`，以前发给这类端点上模型的请求全部失败。现在请求会改用 `max_tokens` 以同样的上限再发一次；在 PenguinHarness 重启之前，之后发给该模型的请求会直接使用它。无需任何设置。
