# The file tree starts from its default width again

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `workspace`

[中文版](2026-12-22-files-tree-width-default.zh.md)

The file tree in the Files panel is about a third of the panel wide until you drag its divider. Earlier versions could save a width that nobody had chosen, and the tree then opened too narrow. Those saved widths are no longer used.

## Details

- A width set by hand in an earlier version is also forgotten once. Drag the divider again to set it.
