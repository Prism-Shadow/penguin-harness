# The text size setting reaches the answers

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `kit`, `web`

[中文版](2026-12-22-answers-follow-the-text-size.zh.md)

Changing the text size in Settings resized the menus, the tables and the files in a conversation, but the paragraphs and lists of an answer stayed at 15 px. At XL an answer was smaller than the table inside it. Paragraphs, lists, their line spacing and the code inside them now grow and shrink with everything else. At M nothing changes.
