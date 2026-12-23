# A conversation you leave while it loads is ready when you come back

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `session`

[中文版](2026-12-23-conversation-left-while-loading.zh.md)

Clicking quickly through the sidebar threw away what a conversation had loaded so far, so coming back to it started from an empty page. The last eight conversations you leave this way now finish loading in the background and open at once when you return. The conversation you are looking at always loads first.
