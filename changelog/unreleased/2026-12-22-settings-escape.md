# Esc leaves Settings from any control that has no use for it

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-22-settings-escape.zh.md)

Esc returned from Settings to the app only while nothing had the focus. After a click on a category, a switch, a select or the empty search field it did nothing.

## Details

- Esc leaves Settings unless something open takes the key first: a dialog, a menu, an open select or combobox, a field with text in it, or an input method that is composing.
- An empty search field lets Esc through. A filled one keeps it and clears itself. Any other filled field keeps its text and gives up the focus. The next Esc leaves.
- This holds after a link to a setting too, which puts the focus on the setting's control.
- An open select counts as an open layer for the app's own shortcuts too, so a shortcut no longer runs behind its list.
