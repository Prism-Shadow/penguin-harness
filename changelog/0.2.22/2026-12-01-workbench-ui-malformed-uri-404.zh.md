# Workbench UI 文件路径包含非法百分号编码时返回 404 而非 500

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2008](https://github.com/Prism-Shadow/penguin-harness/pull/2008)

[English](2026-12-01-workbench-ui-malformed-uri-404.md)

请求 Workbench UI 静态资源路径时若包含非法百分号编码（例如 `/workbenches/<id>/ui/%E0%A4%A`），此前 `decodeURIComponent` 会抛出未捕获的 `URIError`，返回 HTTP 500。

## 细节

- `GET /:id/ui/*` 现与同文件的 `GET /:id/sdk/ui/*` 保持一致，捕获 `decodeURIComponent` 异常并返回 `404 not_found`。
