# Experiment overview ETag tracks the returned body

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-overview-etag.zh.md)

`GET /console/v1/experiments/:expId` now computes the ETag from the overview it returns, so a queued, running, or completed run invalidates the client's `If-None-Match` validator instead of serving a stale `304`. The response body's `etag` always matches the `ETag` header.
