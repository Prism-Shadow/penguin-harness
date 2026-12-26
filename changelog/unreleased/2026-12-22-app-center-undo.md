# An app hidden from App Center, and every move there, can be taken back

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `library/workbench`, `web`, `server`

[中文版](2026-12-22-app-center-undo.zh.md)

Hiding an app from App Center said nothing, and the way back was in a menu. The app now goes at once, and a short line offers Undo, which puts it back where it was. The same line follows every move, group and ungroup, and ⌘Z (Ctrl+Z) does the same while it shows.

## Details

- Several changes in a row can be undone in a row, the last one first. An Undo holds even when the page is reloaded right after it.
- Hiding an app takes it from the App Center of everybody in the project, and the line says so.
- F2 renames a group (its name is selected, so typing replaces it), and Delete hides an app or ungroups a group. The arrow keys go on from one section to the next, and the down arrow in the search box goes to the cards.
- When a card leaves the page, the focus goes to the one beside it, and after ungrouping to the group's first app. An Undo that takes the focused card away gives the focus to what it brought back, and with no card left it goes to the search box.
- When the server refuses to hide an app, the app is back in its group at once. What was moved in the meantime goes back too, so the group is never lost.
