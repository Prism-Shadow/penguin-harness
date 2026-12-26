# A page that goes is not laid out one more time

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `web`, `kit`

[中文版](2026-12-24-leaving-page-unread.zh.md)

Shortly after a switch, when the conversation that was left goes off the screen for good, the browser had to style and lay it out once more, because the transcript and the message box read their positions. They now read nothing there: a transcript that follows its end comes back to its end anyway, and the message box doesn't need the position any more.
