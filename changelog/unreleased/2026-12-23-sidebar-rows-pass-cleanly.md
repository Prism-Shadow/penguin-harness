# Names in the sidebar no longer print over each other as it rearranges

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `session`

[中文版](2026-12-23-sidebar-rows-pass-cleanly.zh.md)

When a chat comes in, leaves or rises, the folders below now glide along with the chats. They used to jump ahead, and for a moment the names of one folder lay over the names of the next.

## Details

- While a chat passes others, their names fade for that moment and come back once it is past. This also holds when several chats move at once.
