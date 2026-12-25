# Three small places: a new group's apps, the switches above a file, the System card

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `kit`, `workbench`, `agent`, `workspace`

[中文版](2026-12-25-three-small.zh.md)

- **App Center:** the "New group" dialog is as high as its apps need, up to the window. Before, it stopped at a fixed height, and with eleven apps the last ones were hidden.
- **Files:** the icons of the file tree and line wrap switches are as large as those of the buttons beside them. The kit's `Toggle` in the size `icon-sm` draws its icon as `Button` does; the pin in a preset's row follows.
- **Agents:** on a phone, the System card has no empty line at its end.
