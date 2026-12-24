# The end of a run updates the conversation list once

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `web`, `session`

[中文版](2026-12-24-one-update-at-the-end.zh.md)

When a run ended in the conversation on screen, the sidebar was drawn once for its new state and again to mark the reply as read. Now both come in the same update.
