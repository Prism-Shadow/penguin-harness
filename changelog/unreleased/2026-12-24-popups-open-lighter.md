# Menus and popovers open with less work

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `kit`, `web`

[中文版](2026-12-24-popups-open-lighter.zh.md)

A menu, popover or hover card no longer styles all of its content again each time its place is measured while it opens.

## Details

- Popups look, stand and move the same.
- Opening one from the row under the message box no longer measures that row again.
- A combobox keeps its measurements, because its list takes its height from them.
