# Queued messages come back in order after Stop

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `library/session`
- **PR:** [#0000](https://github.com/Prism-Shadow/penguin-harness/pull/0000)

[中文版](2026-12-23-queued-messages-order.zh.md)

Fixed the order of queued messages that return to the message box when you stop a run. They now stand in the order you typed them, before the text already in the box. They used to come back in reverse.
