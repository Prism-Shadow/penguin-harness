# Going back to a conversation does not work out the page's style twice

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `ui`

[中文版](2026-12-23-theme-style-read-once.zh.md)

Each time a conversation came back, its replies asked for the theme's text style, and the browser worked out the style of the whole page to answer. It is now asked for again only after the theme has changed.
