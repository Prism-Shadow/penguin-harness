# A conversation you open is there at once, and nothing in it moves

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `kit`, `server`

[中文版](2026-12-23-conversation-comes-whole.zh.md)

When you opened a conversation, an empty page came first, then its text and message box, and after that one thing after another arrived and pushed the text up or down. The page now comes with all of it.

## Details

- The card with the files a reply names comes with the messages, on the first visit too and on a busy computer.
- Pictures and diagrams of the last replies are there at their full size. The conversation waits for them for 0.6 seconds at most.
- The token counts under a reply and the labels in the message box no longer fade in. They still do when you make the column narrower or wider.
- The notice about a model's context window stands over the message box from the first frame. If the app only learns the numbers later, the notice waits until you open the conversation again or send a message.
