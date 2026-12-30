# The file tree starts from its default width again

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `workspace`

[中文版](2026-12-22-files-tree-width-default.zh.md)

The file tree in the Files panel is about a third of the panel wide until you drag its divider. Earlier versions could save a width that nobody had chosen, and the tree then opened too narrow. Such a saved width is no longer used.

## Details

- A width you set in an earlier version is kept if it is over 256 px, which no default reaches. One of 256 px or less is forgotten once; drag the divider again to set it.
