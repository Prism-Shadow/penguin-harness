# Resizing the side panel no longer redraws the file browser at every step

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `workspace`, `ui`

[中文版](2026-12-22-files-panel-resize-renders-less.zh.md)

Dragging the side panel's edge with files open does much less work per frame. The whole file browser, its tree and the open file had rendered again for every pixel.

## Details

- The panel's width, the tree's width and the document reader's width are now kept outside React's state. The browser renders again only when it changes between one column and two, and the reader only when its outline moves beside the text or away from it.
