# No key is lost right after a list or a popover closes

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `kit`, `web`

[中文版](2026-12-25-focus-back-at-once.zh.md)

Press Escape in the model list and type on: every key is now in the message box. Before, a key pressed while the list was still fading out was lost.

## Details

- This holds for every popover, for the lists of choices, for the "?" hints and for a picture opened large. Dialogs, side sheets and menus already worked this way.
- Escape pressed twice closes only what was open. Before, the second press could also close what was behind it, such as Settings.
- A field you click while a list closes keeps the focus.
