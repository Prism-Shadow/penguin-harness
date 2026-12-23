# An open file keeps its place through quick window changes

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `ui`

[中文版](2026-12-23-place-kept-through-quick-crossings.zh.md)

A file you are reading in the Files panel stays at the same line when the window gets narrow and wide again in quick succession. It could jump to another part of the text when the next change came while the sidebar was still sliding.

## Details

- This goes for rendered text, such as Markdown.
