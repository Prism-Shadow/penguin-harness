# A message box that grows or shrinks renders less of the page

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `session`, `ui`

[中文版](2026-12-22-message-box-fold-renders-less.zh.md)

Typing a message that grows the box stays smooth in a long conversation. The whole conversation page had rendered again on every frame in which the box changed height.

## Details

- The conversation's height, which the outline beside it takes its marks from, is now kept outside React's state. The outline renders again when another mark fits, not on every frame.
- The side panel measures its area the same way.
