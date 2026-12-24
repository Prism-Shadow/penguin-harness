# A row that leaves a list costs the page less

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `web`

[中文版](2026-12-24-leaving-row-no-sheet.zh.md)

When a conversation came into a folder, the last one shown left, and the page was given a style sheet just to lift that row out of the list. The browser then went through the whole page's styles again while the rows were moving. The row now carries those styles itself, so the page has less to do in that moment. The same goes for every list whose rows fade out. Nothing looks different.
