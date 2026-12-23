# Chats no longer move under the pointer

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `session`

[中文版](2026-12-22-sidebar-rows-hold-still.zh.md)

A chat that starts running keeps its place in the sidebar. It used to jump to the top of its folder, so a click could open the chat that had moved into its place. It now rises once its run is over.

## Details

- While the pointer is over the sidebar, or the keyboard is in it, no chat changes place, comes in or goes away, not even when a machine connects. Half a second after you leave, the list catches up and the rows glide to their new places.
- A chat that is archived or deleted elsewhere meanwhile stays in its place, dimmed, until you leave.
- What you do yourself shows at once: a chat you start, archive or delete, more chats you ask for, a search.
- Archiving a chat takes only that chat off the list; what waited for you to leave still waits. Deleting the open chat no longer moves the list to the chat that opens next.
- The list also holds still while you drag a chat or scroll with a finger.
- In a scrolled list, a chat that rises leaves the others where they are. The list used to follow it to the top.
- If you type elsewhere with the pointer still resting on the sidebar, that counts as having left.
