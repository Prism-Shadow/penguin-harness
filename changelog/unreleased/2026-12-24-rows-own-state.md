# A mark on one conversation no longer redraws the sidebar

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `web`, `session`

[中文版](2026-12-24-rows-own-state.zh.md)

When a conversation began or stopped waiting for approval, or its number of background tasks changed, the whole sidebar was drawn again. Now only that conversation's row is. The order of the conversations is unchanged.
