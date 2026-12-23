# Code keeps its colours on a busy machine

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-23-code-keeps-colours.zh.md)

While the machine was busy, a line of code in a reply or a file could lose its colours part of the way through, and it stayed like that until the page was loaded again. Lines are now coloured to the end.

## Details

- A line of more than 3,000 characters, such as minified code, is shown without colours, so that it doesn't hold up the page or the colours of other code.
