# A closed window gives the keyboard back

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `kit`, `web`, `session`, `model`, `plugin`

[中文版](2026-12-23-window-gives-focus-back.zh.md)

After closing a window with a text field in it, such as a model's settings, Tab started again at the top of the page. It now goes on from the card or button that opened the window.

## Details

- This happens as the window starts to close, so what you type right after Escape is not lost.
- If you still hold the Enter key that saved a name, it no longer opens the row's menu again.
- When the button that opened the window has gone, as after deleting an item, the keyboard goes on in the same list, not on a button you used earlier.
