# App Center: every change can be undone, and the cards answer the keyboard

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `library/workbench`, `web`

[中文版](2026-12-29-app-center-undo.zh.md)

After a move, a new group or a hidden app, a short line says what was done and offers Undo. ⌘Z (Ctrl+Z) does the same while the line shows.

## Details

- Several changes in a row can be undone in a row, the last one first.
- Hiding an app takes it from the App Center of everybody in the project, and the line says so. When the server refuses, the app is back in its group at once.
- The arrow keys, Home and End walk the cards. F2 renames a group, and Delete hides an app or ungroups a group.
- When a card leaves the page, the focus goes to the one beside it.
