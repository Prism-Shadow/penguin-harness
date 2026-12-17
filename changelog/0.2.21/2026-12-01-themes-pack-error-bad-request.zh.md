# 无效主题包上传返回 400 错误而非 500

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `server`
- **PR:** [#1994](https://github.com/Prism-Shadow/penguin-harness/pull/1994)

[English](2026-12-01-themes-pack-error-bad-request.md)

`POST /api/themes` 现将畸形或损坏主题包抛出的 `ThemePackError` 统一映射为 `400 theme_invalid`（附带文件与原因明细），不再返回 `500` 服务器错误。
