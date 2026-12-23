# A draft keeps the words from both devices

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `packages/web`, `packages/server`, `library/session`, `library/organization`, `library/auth`

[中文版](2026-12-23-drafts-keep-words.zh.md)

What you had typed on one device could vanish when you typed a letter into the same conversation, or only opened New chat, on another. The last device to save replaced the whole draft.

## Details

- A message box now keeps what was written in the same draft on another device or in another window, and shows it. The other device's words come first, yours after them on a line of their own.
- This holds in conversations, New chat, draft conversations in the sidebar and channels, also when a device was offline in between.
- A message you sent or a draft you emptied stays gone everywhere. If you typed something after it on another device, only that is left.
- The box never changes while an input method is composing. The caret and the selection stay where they are, and one undo takes the words out of this box again without deleting them on the other device.
- `PATCH /api/me/drafts` takes `known` and answers with the drafts it left alone in `held`; `GET /api/me/drafts` takes `?key=` and lists `emptied`; the event `drafts_changed` tells a user's pages which drafts have changed. Clients that send no `known` save as before.
