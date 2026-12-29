# The sidebar shows all of a folder in one click, and every folder in one list

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `session`

[中文版](2026-12-22-sidebar-list-whole.zh.md)

"Show 127 more chats" now shows all 127. It used to show ten more per click, so a long folder took a dozen. Folders are no longer split into pages of ten: scrolling reaches all of them.

## Details

- An opened folder stays open when the list refreshes, until "Show less" folds it back to its first ten.
- If a server does not answer for the rest, the row says so and a click tries again.
- The folders ask for their first conversations in one request, however many there are.
- While a folder's chats load, it holds their exact room, so the folders below no longer jump when they arrive.
- A folder you add is scrolled into view.
