# A waiting message stays on screen until it is in the conversation

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `session`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2450](https://github.com/Prism-Shadow/penguin-harness/pull/2450)

[中文版](2026-12-23-queued-row-stays.zh.md)

When a waiting message went out, after **Interrupt** or because the reply had ended, it left the list above the input box before it appeared in the conversation. For up to half a second, and longer while a tool server connected, it was nowhere. Its row now stays until the message is in the conversation.

## Details

- While the row stands for a message that is already going out, it can no longer be recalled.
- A steering message that interrupts the reply changes from "queued" to "interrupting" in one step.
