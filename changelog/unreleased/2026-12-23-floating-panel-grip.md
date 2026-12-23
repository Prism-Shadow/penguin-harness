# A floating panel follows the hand from the first pixel

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-23-floating-panel-grip.zh.md)

When you resized a floating panel by its corner, the first movement made it jump. A panel on the left or at the top jumped by its own width or height, and one at the bottom right by the few pixels you had pressed inside it. It now follows the hand from where you pressed. Escape puts the old size back and leaves the panel open, a drag goes on over a web page, and it ends when the pointer is lost.
