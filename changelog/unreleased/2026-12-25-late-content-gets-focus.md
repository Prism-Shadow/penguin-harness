# A dialog that is still loading hands the keyboard to its first field

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-25-late-content-gets-focus.zh.md)

When a dialog or side sheet opened before its content was there, you had to press Tab to get into it. Now the first field or choice has the focus as soon as it arrives. If you have already pressed a key or the mouse, the focus stays where it is, and it never goes to a button that acts at once, such as Delete.
