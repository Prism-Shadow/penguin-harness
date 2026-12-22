# The open file stays at the line you are reading when the window changes size

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `ui`, `workspace`

[中文版](2026-12-23-open-file-keeps-its-place.zh.md)

Making the window or the side panel narrower keeps the line you are reading at the top of the open file, and making it wide again brings you back to exactly where you were. In a narrow window the panel moves to the bottom, and the file had opened at its start or at an unrelated place.

## Details

- This holds for rendered Markdown and for source files, with and without line wrapping.
- A conversation you come back to opens its file at the same line, also when the panel has another width by then.
