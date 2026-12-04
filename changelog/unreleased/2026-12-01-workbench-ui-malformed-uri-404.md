# Malformed percent-encoding in workbench UI file URLs returns 404 instead of 500

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2008](https://github.com/Prism-Shadow/penguin-harness/pull/2008)

[中文版](2026-12-01-workbench-ui-malformed-uri-404.zh.md)

Requesting a workbench UI asset path with invalid percent-encoding (for example `/workbenches/<id>/ui/%E0%A4%A`) threw an uncaught `URIError` from `decodeURIComponent` and returned HTTP 500.

## Details

- `GET /:id/ui/*` now guards `decodeURIComponent` the same way `GET /:id/sdk/ui/*` already does, answering `404 not_found` for malformed percent-encoded paths.
