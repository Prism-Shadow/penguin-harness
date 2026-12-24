# A table or code block that joins a reply no longer restyles the others

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `kit`, `ui`

[中文版](2026-12-24-joining-block-restyles-little.zh.md)

Eight rules named the later of two neighbours only by its slot, or by being a list item. The browser then styled every slot and every list item of a reply again whenever a table or a code block joined it. Pulling the scrollbar through a long reply that is drawn in part took 160,000 such steps and now takes 13,000. The rules name what they mean, and a test refuses the form. Nothing looks different.
