# Names in the sidebar no longer print over each other as it rearranges

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `session`

[中文版](2026-12-23-sidebar-rows-pass-cleanly.zh.md)

When a chat comes in, leaves or rises, the folders below now glide along with the chats. They used to jump ahead, and for a moment the names of one folder lay over the names of the next.

## Details

- Chats that pass others on the way are drawn over them, also when several move at once.
