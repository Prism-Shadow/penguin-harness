# An open menu is no longer covered by a message

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `kit`, `web`

[中文版](2026-12-29-menu-over-message.zh.md)

A menu, a list of choices or a hint opened in the corner of the window now stands over the message shown there. "Saved" could cover the last entries of the menu of a row just added.

For pages written with the kit: menus, `Select`, `Combobox` and `Tooltip` stand at the same layer as the toasts and after them. Dialogs and popovers stay below.
