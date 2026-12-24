# The Task Manager no longer jumps as its data comes

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `task-manager`, `kit`, `web`

[中文版](2026-12-24-task-manager-loads-in-place.zh.md)

The grey blocks were lower than the cards that followed, and the notice about CPU and memory had no place kept for it, so the list moved down with the first answer. The blocks now take the size that the cards and the notice had on your last visit, at every width and text size. A first visit uses a typical size, so there the list can still move, by about 50 pixels in a wide window and up to about 120 in a narrow one. When the first read fails, Retry keeps the keyboard focus while it reads, then hands it to the page. The kit's Skeleton takes the size of what you put in it.
