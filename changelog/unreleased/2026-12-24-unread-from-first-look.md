# Only new replies are marked as unread

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `packages/web`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2454](https://github.com/Prism-Shadow/penguin-harness/pull/2454)

[中文版](2026-12-24-unread-from-first-look.zh.md)

In a new browser, or in a Project where you hadn't opened a conversation yet, every old conversation was marked as an unread reply. Opening one of them then took the mark from all of them, including from replies that really were new. Now old conversations start without a mark, a new reply gets one, and it keeps it until you open that conversation.
