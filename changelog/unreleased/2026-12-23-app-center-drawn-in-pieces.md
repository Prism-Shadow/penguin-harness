# App Center opens without a long frame

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `packages/web`

[中文版](2026-12-23-app-center-drawn-in-pieces.zh.md)

App Center is now drawn in small pieces while the page before it stays on screen, as a conversation already is. The longest frame of its first opening falls from about 42 to 18 ms, of a later one from 26 to 19 ms. The first opening shows its cards about 30 ms later than before.
