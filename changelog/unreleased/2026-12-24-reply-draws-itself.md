# A running reply no longer draws the messages above it

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `web`, `session`

[中文版](2026-12-24-reply-draws-itself.zh.md)

While a reply was running, every message on screen was drawn again about eight times a second, and several more times as the reply ended. Now only the messages that changed are.
