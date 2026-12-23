# News from one chat no longer redraws the open one

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `web`, `session`

[中文版](2026-12-23-what-changed-is-drawn.zh.md)

When another chat started, finished or got its title, the open chat was drawn again as well. Now it only follows its own chat, so typing and reading stay smooth while others are at work.
