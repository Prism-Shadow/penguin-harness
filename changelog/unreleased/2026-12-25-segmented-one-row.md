# A row of choices no longer breaks in two when it fits

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-25-segmented-one-row.zh.md)

At some label widths `Segmented` took the rounding to whole pixels for a lack of room and broke into two rows across the page. It stays on one row now wherever the labels fit.
