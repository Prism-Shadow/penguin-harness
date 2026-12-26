# Dragging the side panel's edge lays the Files panel out once per frame

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `ui`, `workspace`

[中文版](2026-12-22-files-panel-lays-out-once.zh.md)

Dragging the side panel's edge with a file open follows the pointer more closely. In every frame the file tree and the file had been laid out twice, the second time to give the tree its width back.

## Details

- The tree's width is now part of the layout itself: a width set by hand, or a share of the panel, within the same bounds as before.
- The file keeps at least 240 px, and the tree opens and closes with the same motion.
