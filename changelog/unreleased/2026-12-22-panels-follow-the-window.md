# The conversation no longer shakes while the window is resized with a panel open

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `session`, `kit`

[中文版](2026-12-22-panels-follow-the-window.zh.md)

With the right panel open, making the window narrower or wider moved the conversation back and forth, and its text wrapped to and fro with it. The panel now follows the window's edge in the same frame, and so does the bottom panel when the window changes its height.

## Details

- The panel gives way so that the conversation keeps its reading width. That new width went through the motion the panel opens with, and every step of the window started the motion again.
- The panel's box now takes its size as a share of the row it stands in, so the browser lays it out together with the window. Opening, closing and a size you choose still move.
- A panel that is still opening while you pull the window finishes the same motion.
- For the kit's `Dock`: a dock that gives way as its parent shrinks sets `--dock-box`, such as `min(640px, calc(100% - 486px))`, next to `--dock-size`.
