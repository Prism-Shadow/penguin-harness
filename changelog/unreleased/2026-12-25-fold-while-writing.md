# A reply being written keeps together when the sidebar folds

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`, `ui`, `kit`

[中文版](2026-12-25-fold-while-writing.zh.md)

When you fold or open the sidebar while a reply is being written, all of its text now moves together with the message box. Before, a paragraph that came during the slide stood at its final place at once, up to 270 px away from the text around it, and paragraphs written just before got there early.

## Details

- No line is cut off at the side on the way, and in a narrow window the text ends where it ended.
- If you make the window very narrow while the sidebar folds, the fold now ends cleanly.
