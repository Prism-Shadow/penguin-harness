# Folders scroll into view with their conversations

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `packages/web`, `packages/kit`, `library/session`

[中文版](2026-12-24-folders-in-view-at-once.zh.md)

In the desktop app, scrolling the conversation list while the app was busy could bring a folder into view without its conversations, and sometimes without its name, for a moment. Both now come into view with the folder. Only a long scroll while the app doesn't respond at all can still show gaps. Scrolling a long list also takes the app less work per frame.
