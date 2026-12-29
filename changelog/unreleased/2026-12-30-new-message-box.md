# The message box of a conversation is new

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `library/session`, `web`

[中文版](2026-12-30-new-message-box.zh.md)

A conversation has a new message box. It grows with what you write, and a button in its corner opens it to the whole column for long texts. The machine, the permission, the model and the context are in a row under it.

## Details

- If the connection ends before the server answers, the app asks the server whether your message arrived before it can be sent again. A message that arrived leaves the box by itself.
- Switching to another conversation and back keeps the text, its caret, the quotations and the files. Uploads go on meanwhile.
- A message is never sent with a looser permission than the one the box shows.
- The "+" menu holds what you add or switch on. How a message is sent while the Agent runs, and whether pictures are uploaded as they are, are now in Settings › Chat & notifications.
- The notice after a request that the provider refused for its length says in one sentence what to change. The provider's own words are under Details.
