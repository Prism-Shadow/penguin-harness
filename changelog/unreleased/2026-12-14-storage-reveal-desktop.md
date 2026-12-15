# Storage: «Show in folder» appears in the desktop app's window

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `plugins`, `ui-gallery`, `docs`
- **PR:** [#2235](https://github.com/Prism-Shadow/penguin-harness/pull/2235)
- **Breaking:** yes — `GET /api/me/storage` and `POST /api/me/storage/refresh` no longer carry `reveal`

[中文版](2026-12-14-storage-reveal-desktop.zh.md)

Settings › Storage never showed «Show in folder» in the desktop app's own window. The page read whether it may show a folder from the usage's `reveal` flag, and its usage reads go over the API socket, which enters every request as a password session, so the flag was always false there. The page now reads the window's session kind from `/api/me`, which is answered over HTTP, and shows the button when it is `desktop`. The usage answers no longer carry `reveal`. `POST /api/me/storage/reveal` is unchanged: it is sent over HTTP and still answers `403` `desktop_shell_only` to any other session.

## Compatibility

A client that read `reveal` from the usage answer asks `GET /api/me` instead: the caller may show a folder when `sessionVia` is `desktop`.
