# The composer's caret stays visible over the Markdown highlight, which reads better

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `ui`, `web`
- **PR:** [#PR_NUMBER](https://github.com/Prism-Shadow/penguin-harness/pull/PR_NUMBER)

[中文版](2026-12-11-composer-markdown-caret.zh.md)

The caret no longer disappears in the conversation composer. The Markdown highlight was painted above the textarea, so the fill under inline code and fenced code blocks covered the caret and the selection there. The highlight now lies under the textarea, which draws its caret, selection and IME text on top of everything. The highlight also follows the textarea more exactly: it wraps at the textarea's fractional text width, where a rounded width could break a line one character apart, and it follows the scroll by a translation that no scroll limit can stop short.

The highlight itself reads better, and still changes no glyph's width. Strong text and headings are drawn heavier by a slight horizontal double strike instead of an outline stroke, which had clogged dense Han characters. Emphasis is slanted wherever the font is measured to slant at its upright widths (the bundled faces), and stays upright on a system face that ships a true italic. An inline code span shares one fill with its backticks. A fenced code block's fill spans the whole width of its lines. Links and bare URLs take the link colour with an underline. Recognition fixes: bold beside Chinese or Japanese text with no spaces around it (`这是**粗体**文字`) is marked, and a `**` straight after closing punctuation closes (`**端口：**7364`), as in the transcript's Markdown. A `*` inside a code span or a URL never pairs with one outside it. A bare `http(s)://` URL is marked up to the first non-URL character, leaving out a sentence's trailing punctuation but keeping a `)` it opened. Link URLs may hold balanced parentheses, and `![alt](src)`, `<https://…>` and thematic breaks (`---`) are recognised. Each line's recognition is remembered, so typing in a long draft re-reads only the line being edited, and only that line is redrawn.
