# Adapter 客户端可执行并轮询 L2 评测

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-server`

[English](2026-12-03-rsi-adapter-client-eval.md)

新增 `AdapterClient.runEval` 与 `AdapterClient.getEvalJob`，通过与其他 Adapter 调用相同的固定 DNS、SSRF 校验、control token 认证通道访问 L2 的 `eval.run` 与 `eval.jobs/:job_id` 端点。评测响应上限为 32 MiB；仅出站 Source 在发起网络请求前即被拒绝。
