# Hiding an app and showing it again ends as asked last

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `library/workbench`

[中文版](2026-12-29-app-center-switch-at-once.zh.md)

An app hidden in the App Center and shown again before the server had answered could end hidden. The two are now written in the order they were asked for, and the list of apps no longer waits for one that is still being written.

An app may also name a Lucide icon in its package.json: `"icon": "chart-column"`, with `"iconHue"` for the color of its tile.
