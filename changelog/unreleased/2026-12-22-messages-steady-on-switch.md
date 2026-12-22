# Messages stand still when you open a conversation

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`

[中文版](2026-12-22-messages-steady-on-switch.zh.md)

Shortly after a conversation opened, the messages on screen disappeared for a moment and slid back in, because loading the earlier messages rebuilt them. They now stay where they are from the first frame. Only a message that is new slides in; messages you scroll back to no longer do.
