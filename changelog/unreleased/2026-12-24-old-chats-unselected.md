# Clean up old chats selects nothing by itself

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `plugins`, `server`, `docs`

[中文版](2026-12-24-old-chats-unselected.zh.md)

Clean up old chats, in Settings › Storage & backup, opened with every chat in its list selected for permanent deletion. It now opens on the chats idle for 30 days or more, archived or not, with nothing selected. One button over the list selects every chat shown and says how many that is. The button at the bottom names the number of chats and the space they free, and so does the confirmation, which says that this can't be undone. For more than ten chats their number has to be typed first. A chat that is used again after it was listed, or is running, is kept, and the message afterwards says how many were deleted and how many stayed. When one chat cannot be deleted, the others still are. Hundreds of chats are deleted a few at a time instead of in one request, which the page gave up on after 20 seconds with an error although the server went on. The dialog counts them and can be stopped, and deleting goes on when you leave the page. Pinned chats are marked, and selecting every chat shown leaves them out. While a changed filter still loads its list, nothing can be deleted. Manage chats works the same way.
