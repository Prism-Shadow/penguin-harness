# A notice that closes leaves a reader near the end where they are

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-23-notice-near-the-end.zh.md)

When a notice above a conversation went at once and the reader had scrolled up by less than its height, the text moved by that distance and the conversation started to follow new replies again. The text now stays where it is, and the conversation follows only after the reader scrolls back down to the end.
