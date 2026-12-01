# Map invalid theme pack uploads to 400 Bad Request

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `server`

[中文版](2026-12-01-themes-pack-error-bad-request.zh.md)

`POST /api/themes` now translates `ThemePackError` failures from malformed or corrupt theme archives into `400 theme_invalid` responses with file and reason details instead of returning `500`.
