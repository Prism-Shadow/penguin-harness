# The conversation list is drawn again only for what changed

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `web`

[中文版](2026-12-23-rows-drawn-for-new-words.zh.md)

Opening App Center or going back to a conversation drew every row of the sidebar's conversation list again five or six times, because the words of the rows' marks were handed on anew each time. A row is now drawn again only when something in it changes.
