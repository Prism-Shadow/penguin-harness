# Opening a conversation no longer draws the whole window again

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `web`

[中文版](2026-12-23-switch-renders-less.zh.md)

Opening a conversation set the current Agent again and asked the panels again what they offer. Both redrew the sidebar and the rest of the window, even when nothing had changed. They now do so only for another Agent or another set of panels.
