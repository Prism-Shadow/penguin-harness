# A dialog opened while the chat page loads stays open

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `session`

[中文](2026-12-25-chat-keeps-open-dialog.zh.md)

While your conversations were still loading, the chat page could close New Project or Project settings by itself a moment after you opened it. It now goes to your last conversation, or to a new one, and leaves the dialog open, without asking whether to discard what you typed there.
