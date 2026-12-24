# Dragging the sidebar's edge leaves the conversations alone

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-25-drag-spares-conversations.zh.md)

When you began or ended a drag of the sidebar's edge, the app worked out the styles of every conversation in the list again, which could hold up those two frames with a long list. It no longer does.
