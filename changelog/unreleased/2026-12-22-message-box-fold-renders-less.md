# Scrolling a long conversation renders less while the message box folds

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `session`, `ui`

[中文版](2026-12-22-message-box-fold-renders-less.zh.md)

Scrolling near the end of a long conversation, where the message box folds and opens, stays smooth. The whole conversation page had rendered again on every frame of the fold.

## Details

- The conversation's height, which the outline beside it takes its marks from, is now kept outside React's state. The outline renders again when another mark fits, not on every frame.
- The side panel measures its area the same way.
