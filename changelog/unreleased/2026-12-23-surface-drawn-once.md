# App Center opens without drawing its cards twice

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `web`

[中文版](2026-12-23-surface-drawn-once.zh.md)

App Center and a panel's start page were drawn hidden first and again in the same frame, to wait for pictures that were already there. They are now held back only while a picture is still being fetched.
