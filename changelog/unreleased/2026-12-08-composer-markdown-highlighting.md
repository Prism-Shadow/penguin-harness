# Lexical rich-text composer with progressive Markdown shortcuts

- **Date:** 2026-12-08
- **Type:** feat
- **Scope:** `ui`, `web`

[中文版](2026-12-08-composer-markdown-highlighting.zh.md)

`ComposerCard` now uses a Lexical (`meta/lexical`) `contenteditable` editor surface paired with a synchronized backing `<textarea>`. Ordinary typing, pasted text, recalled history, and example fills stay literal plain text (`ParagraphNode` + `TextNode`) by default so code identifiers (`snake_case`, `__dunder__`), expressions, and raw snippets are never unexpectedly parsed as Markdown.

When the user actively types a curated Markdown shortcut (`# `, `> `, `- `, `1. `, `- [ ] `, ```` ```lang ````, `**bold**`, `*italic*`, `***bold italic***`, `` `code` ``, `~~strike~~`, `[label](url)`) or uses rich-text keybindings (`Ctrl/Cmd+B`, `Ctrl/Cmd+I`), `@lexical/markdown` transforms the trigger in place and pushes an undo step so `Ctrl/Cmd+Z` reverts the formatting back to literal characters. The browser's native caret, selection, word-wrap navigation, and IME composition work directly on the single editor surface.
