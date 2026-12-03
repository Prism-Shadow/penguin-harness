# Benchmark case detail returns the initial workspace

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-case-workspace.zh.md)

`GET /console/v1/benchmarks/:id/cases/:caseId` now returns the case's initial workspace files with UTF-8 or base64 content and byte counts. Content is capped at 256 KiB per file and 2 MiB per case; a larger file is returned as metadata with `truncated: true` and no encoding. Post-run workspace file diffs are not included in this endpoint yet.
