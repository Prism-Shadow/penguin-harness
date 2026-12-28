# Fix RSI replay across SDKs and preserve candidates on invalid failure records

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `rsi`
- **PR:** [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[中文版](2026-12-28-rsi-replay-failed-runs.zh.md)

The TypeScript and Python SDKs aligned per-case standard deviation calculations by multiplying each deviation by itself and adding the squares from left to right. Both retained exact checks when replaying JSON records.

`update` began checking `failed_runs` on both the baseline and challenger before changing the tree. Unknown case IDs, non-integer or out-of-range run indices and duplicate case/run pairs left the candidate unchanged.

When one evaluation failed, `update` also checked the other record’s evaluation ID, per-case scores and statistics before rejecting the challenger. Malformed evidence left pending candidates and previously promoted versions in place.
