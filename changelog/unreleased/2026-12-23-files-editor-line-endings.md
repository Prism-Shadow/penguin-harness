# Editing a file in the Files panel keeps its line endings

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#2465](https://github.com/Prism-Shadow/penguin-harness/pull/2465)

[中文版](2026-12-23-files-editor-line-endings.zh.md)

Saved a file edited in the Files panel with the line endings it had.

## Details

- Changed only the lines that were edited. One edit to a file with Windows (CRLF) line endings used to turn every line of it to LF.
- Ended new lines the way the file's first line ends, and left a file that mixes both kinds as it was outside the edit.
