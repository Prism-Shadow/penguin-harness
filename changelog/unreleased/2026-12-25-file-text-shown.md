# The file preview shows code that contains colors as it is in the file

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `library`

[中文版](2026-12-25-file-text-shown.zh.md)

A code line with an inline style, such as `<b style="color:#d73a49">`, showed another text in the file preview and in the editor: the color was replaced by a name of our own. Every file is now shown letter by letter as it is. What the editor saved was always the real text.
