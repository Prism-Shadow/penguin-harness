# Adapter client can run and poll L2 evaluations

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-adapter-client-eval.zh.md)

Added `AdapterClient.runEval` and `AdapterClient.getEvalJob`, which call the L2 `eval.run` and `eval.jobs/:job_id` endpoints through the same pinned, SSRF-validated, control-token-authenticated request path as the other adapter calls. Eval responses are capped at 32 MiB, and push-only sources are refused before any network request.
