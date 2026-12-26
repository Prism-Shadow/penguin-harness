# The Files panel stays filled when a narrow window moves it to the bottom

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `web`, `ui`

[中文版](2026-12-23-panels-move-with-their-tab.zh.md)

When the window gets too narrow for a side panel, the Files panel moves to the bottom with the open file in it, and nothing is loaded again. The panel had been built anew on each side of that width and stood empty for almost half a second.

## Details

- The same goes for a conversation's other tools, and for a tab you move to the other edge yourself.
- Scroll positions and the search field you are typing in move with the panel.
- The panel takes its new place at once, as it does when you move it by hand.
