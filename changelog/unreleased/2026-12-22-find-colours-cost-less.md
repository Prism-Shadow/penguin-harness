# Find's highlight colours no longer slow down every other change on screen

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `kit`, `ui`

[中文版](2026-12-22-find-colours-cost-less.zh.md)

Any change that restyles part of the page, such as a drag, a hover or a scroll, costs up to a quarter less time in the browser's style step. The colours of find results had been worked out again for every element, with no search open.

## Details

- The colours are now set once, on the page's root, and the text inherits them. Results look the same, and the current one still stands out from the others.
- A browser that does not hand these colours down gets them on every element, the first time a search opens.
