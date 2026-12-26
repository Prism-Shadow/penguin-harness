# A row of choices no longer breaks its words in a narrow window

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `kit`, `web`

[中文版](2026-12-22-choices-keep-their-words.zh.md)

In a narrow window or with large text, a choice such as Theme or Text size used to break a word over two lines, or cut it off. Now every word stays whole. When the choices don’t fit beside their label they move under it at full width, and when they still don’t fit they wrap into even rows.
