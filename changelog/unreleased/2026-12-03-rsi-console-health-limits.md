# Console source health and write bounds

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-console-health-limits.zh.md)

Source health now probes both `/v1/info` and `skills.pull` for pull sources, reports the active Skill summary, refuses a pull source without an endpoint, and reports the latest session sync state for push sources. Console JSON write endpoints are capped at 2 MiB, and Benchmark import rejects non-string content and non-`utf8`/`base64` encodings with `400 invalid_request`.
