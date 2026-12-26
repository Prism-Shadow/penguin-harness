# An element that comes or goes no longer restyles everything beside it

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `kit`, `web`

[中文版](2026-12-24-last-child-restyles-nothing.zh.md)

One rule for the last row of a table styled whatever is inside "a last child". The browser took that for every element: each time a page came or went, the whole conversation beside it had its styles worked out again, in the frame that shows the new page too. The rule now names the table's cells. Tables look the same.
