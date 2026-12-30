# Require genuine `evaluation_failed` evidence before retiring RSI challengers

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `rsi`
- **PR:** [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[中文版](2026-12-30-rsi-failure-evidence-validation.zh.md)

The TypeScript and Python SDKs’ `update` gate restricted failure-triggered challenger retirement to records whose top-level `failure_code` is `evaluation_failed`, whose `bundle_sha256` is a non-empty string, and whose `failed_runs` list contains at least one valid `evaluation_failed` cell entry.

Non-evaluation failure records (`invalid_request`, `benchmark_invalid`, `version_changed`) and corrupted `evaluation_failed` records with empty `failed_runs` or non-`evaluation_failed` entries now refuse comparison with `incomplete_matrix` while leaving the candidate tree and any previously promoted version unchanged. Genuine `evaluation_failed` records with intact `failed_runs` evidence continue to retire non-root challengers as before.
