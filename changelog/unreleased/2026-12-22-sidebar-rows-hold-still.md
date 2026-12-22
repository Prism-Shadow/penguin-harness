# Chats no longer move under the pointer

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `session`

[中文版](2026-12-22-sidebar-rows-hold-still.zh.md)

A chat that starts running keeps its place in the sidebar. It used to jump to the top of its folder, so a click could open the chat that had moved into its place. It now rises once its run is over.

## Details

- While the pointer is over the sidebar, or the keyboard is in it, no chat changes place and no new one comes in at the top. Half a second after you leave, the list catches up and the rows glide to their new places.
- A chat you start yourself shows at once.
- If you type elsewhere with the pointer still resting on the sidebar, that counts as having left.
