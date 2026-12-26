# Keys typed right after opening search no longer reach the message box

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-23-palette-first-keys.zh.md)

Search now has the keyboard as soon as the press that opens it is over. For a moment after ⌘K, keys still went to whatever had the focus before: the first letters of a search could land in the message box, and an Enter could send the unfinished draft in it. Closing search still puts the caret back where it was.
