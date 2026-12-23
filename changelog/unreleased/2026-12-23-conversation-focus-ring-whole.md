# The conversation's focus ring is whole

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-23-conversation-focus-ring-whole.zh.md)

When you scroll a conversation with the keyboard, the ring around it is drawn over the messages. Code blocks and other filled boxes had covered parts of it as they passed the edge.

## Details

- `MessageScroller` draws the ring for its viewport.
