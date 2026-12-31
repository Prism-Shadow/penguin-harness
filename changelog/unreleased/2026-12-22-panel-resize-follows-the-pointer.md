# Dragging the sidebar or the side panel keeps up with the pointer

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `kit`, `session`, `workspace`

[中文版](2026-12-22-panel-resize-follows-the-pointer.zh.md)

Dragging the sidebar's edge or the side panel's edge follows the pointer with a long conversation or a large diff open. Each move had restyled every element on the page and re-rendered the panel.

## Details

- The width a drag writes stops at the frame it sizes: the conversation, the page and what the panel holds no longer inherit it, and pressing or releasing the sidebar's edge no longer restyles the page.
- While an edge is dragged the kit's handles write the size to the DOM and render nothing; the app stores the width once, at the release.
- A panel beside the conversation renders again when its own width changes, not for every pixel the sidebar or the window gains.
