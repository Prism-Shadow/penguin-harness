# The notice about a model's context window no longer pushes the text up

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`

[中文版](2026-12-22-notice-steady-on-switch.zh.md)

When an Agent's compaction threshold is above the model's context window, a notice stands over the message box. It used to unfold about a second after you opened a conversation and push the text up. It is now there from the first frame, together with the model's name and thinking level. If the app only learns the numbers later, the notice waits until you open the conversation again or send a message.
