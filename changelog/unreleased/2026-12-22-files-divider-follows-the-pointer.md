# The divider in the Files panel follows the pointer again

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `workspace`

[中文版](2026-12-22-files-divider-follows-the-pointer.zh.md)

Dragging the divider between the file tree and the open file works for the whole drag. It had moved with the first few pixels and then stopped.

## Details

- A tree width set by hand is kept as it is when the side panel gets wider or narrower. The tree gives way only when the file would have less than 240 px, and takes its width back when there is room again.
- Dragging the tree shut hides it, and the tree button shows that. Dragging back before letting go brings it back.
- A width that was never set by hand is no longer saved as if it had been.
