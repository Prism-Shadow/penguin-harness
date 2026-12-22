# Page transition styles no longer cost time on every other change

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `ui`

[中文版](2026-12-22-page-transition-rules-cost-less.zh.md)

Changes on screen are styled a little faster. The rules for the fade between pages had been checked against every element on every change, though they only ever apply to the page's root.

## Details

- The fade between pages and between themes has the same animations, timing and curves as before, with and without reduced motion.
