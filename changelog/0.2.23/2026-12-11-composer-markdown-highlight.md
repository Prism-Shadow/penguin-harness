# The composer highlights Markdown and sends exactly what was typed

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `ui`, `web`
- **PR:** [#2071](https://github.com/Prism-Shadow/penguin-harness/pull/2071)

[中文版](2026-12-11-composer-markdown-highlight.zh.md)

The conversation composer highlights the Markdown in a draft as it is typed. Headings and strong text are drawn heavier, inline code and fenced blocks get a fill, links take the link colour, quotes are muted, and the markers themselves (`#`, `>`, list markers, `**`, backticks, fences) stay visible in a dimmed ink. The highlight is a layer over the textarea, which is still the only editing surface. What is sent, cached as a draft or recalled with ↑ is the typed text, byte for byte: `* x`, `2*3*4`, backslashes such as `C:\temp\*.txt` and list numbering such as `3.` followed by `5.` all stay as typed. Recognition errs towards plain text: a single `*` between letters or digits marks nothing, and `_` never marks emphasis. Paste, undo, Enter and Shift+Enter, ↑ recall, the slash menu and the mobile dock work as before. The highlight steps aside while an IME composition is open. Sent user messages are still shown as plain text, with session ids linked.
