# A draft keeps the words from both devices

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `packages/web`, `packages/server`, `library/session`, `library/organization`, `library/auth`, `library/workspace`, `library/db`

[中文版](2026-12-24-drafts-keep-words.zh.md)

What you had typed on one device could vanish when you typed a letter into the same conversation, or only opened New chat, on another. A message you had already sent could come back into the box, or into the drafts in the sidebar. The last device to save replaced the whole draft.

## Details

- A message box now keeps what was written in the same draft on another device or in another window, and shows it. Where both wrote at the same place, the words that were saved first come first, and the others follow on a line of their own.
- This holds in conversations, New chat, draft conversations in the sidebar and channels, also when a device was offline in between.
- The server takes the words of a message out of its draft as soon as it accepts the message, also when the page is closed right after Send. A refused message stays in the box.
- What you type while the page changes to a new conversation, right after its first message, stays in one piece, also in the middle of a word. So does a waiting message that you take back and whose conversation you leave before it is there.
- What you type directly behind a message that is on its way goes along to its conversation. No piece of it stays in New chat or in the sidebar, and no word of the message stays with it.
- Each draft in the sidebar is saved on its own. Parking, sending or deleting one no longer touches the others.
- The box never changes while an input method is composing. The caret and the selection stay with their words. When words from elsewhere come in, undo starts anew: what you typed before that can no longer be undone.
- If both sides changed the same word, both versions stay, one after the other.
- Known limit: if you press New chat on one device while the same words are being sent on another one, the message goes out and the draft stays in the sidebar as well. This can take several seconds when the Agent is still loading.
- After the update, reload browser windows that were open before it. Such a window can still write over a draft. The desktop app starts all its windows anew by itself.
- `PATCH /api/me/drafts` takes `browser` and `saves`, each naming the state of the draft it began at, and answers what became of each; `GET /api/me/drafts?browser=` lists the states as well. The event `drafts_changed` tells a user's pages which drafts have changed. Clients that send `drafts` alone save as before.
- The database has two new tables, `user_parked_drafts` and `user_draft_states`. Earlier versions open the same data: a copy of the sidebar's drafts stays where they look for it.
