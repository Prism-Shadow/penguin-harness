# The old library's text styles are in the page only with its plugins

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `web`, `kit`, `library`

[中文版](2026-12-25-older-text.zh.md)

The old component library's sheets for Markdown, code, diffs, tables, chat bubbles, charts and weather pictures no longer load with every page. They come with a plugin built on that library and go with the last one. Those for tables, charts, chat bubbles and weather pictures had stopped loading for such plugins; they are back.

## Details

- In the file editor, a line you are typing in dark mode keeps a light ink until it is colored.
- In a Markdown file's source, headings and bold words are bold in light mode too, as they were in dark mode.
- Chinese inside a formula and a formula that can't be read take their look from the kit.
