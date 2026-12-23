# App Center's cards arrive in smaller steps

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `library/workbench`

[中文版](2026-12-23-app-center-cards-in-small-steps.zh.md)

After the first cards, eight more were drawn in each frame, both when App Center opened and after each letter of a search, which was too much for one frame. Now it is four, and a search starts with its first eight matches. A closed group no longer measures the page as it opens, and the recently used row is drawn once when all its cards fit.
