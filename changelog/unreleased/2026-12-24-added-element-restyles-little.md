# Adding an element no longer restyles every part after it

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `kit`, `ui`, `web`

[中文版](2026-12-24-added-element-restyles-little.zh.md)

Three rules named the first of two neighbours only by its tag, such as "a paragraph after a paragraph". The browser then went through them for every element added anywhere: one put at the front of the window had 700 others styled again, one at the front of a conversation 350. The rules now name what they mean, and a test refuses the form. Nothing looks different.
