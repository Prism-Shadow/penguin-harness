# A chat deleted elsewhere no longer hands your typing to another chat

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `session`

[中文版](2026-12-23-deleted-chat-stays.zh.md)

If the chat you are in is deleted in another window, on another device or together with its Agent, its page now stays and says “This conversation was deleted”. What you had not sent is still there, messages in the queue and attached files included: go on typing, copy it, or start a new chat with it. Before, the window jumped to another chat without a word, and what you went on typing landed there.

When you delete the open chat yourself, the next chat still opens, but its message box no longer takes the keyboard. A chat whose server does not answer for a moment stays open too, and a link to one says so and offers to try again.
