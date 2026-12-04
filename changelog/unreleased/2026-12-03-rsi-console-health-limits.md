# Console source health and write bounds

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-console-health-limits.zh.md)

Source health now probes both `/v1/info` and `skills.pull` for pull sources, reports the active Skill summary, refuses a pull source without an endpoint, and reports the latest session sync state for push sources. Console JSON write endpoints are capped at 2 MiB. Benchmark import rejects non-string content, non-`utf8`/`base64` encodings, unsafe `rel_path` values, malformed base64, and more than 500 files with `400 invalid_request`.
