# An app hidden from App Center, and every move there, can be taken back

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `library/workbench`, `kit`, `library/session`

[中文版](2026-12-22-app-center-undo.zh.md)

Hiding an app from App Center said nothing, and the way back was in a menu. The app now goes at once, and a short line offers Undo, which puts it back where it was. The same line follows every move, group and ungroup, and ⌘Z (Ctrl+Z) does the same while it shows.

## Details

- The arrow keys, Home and End walk the cards, F2 renames a group, and Delete hides an app or ungroups a group. The down arrow in the search box goes to the cards.
- When a card leaves the page, the focus goes to the one beside it, and after ungrouping to the group's first app.
- Opening an app no longer moves the cards while the page fades out.
- Hovering the cards and scrolling under the pointer take less work per frame.
- In the kit, `DestinationGrid` handles these keys, and `moveFocusInGrid` does it for other grids.
