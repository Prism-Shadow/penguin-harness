# Taking something off the page no longer restyles what stands beside it

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `kit`

[中文版](2026-12-24-no-bare-sibling.zh.md)

One rule, for the hairline between the rows of a settings card, was written so broadly that the browser worked out the styles of everything beside an element again whenever that element left the page. On leaving Settings that was the whole conversation. The rule now names its rows; the hairlines look the same.
