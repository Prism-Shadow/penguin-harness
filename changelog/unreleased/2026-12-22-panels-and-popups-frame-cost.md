# Panels, the search palette and selects open with less work per frame

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `ui`

[中文版](2026-12-22-panels-and-popups-frame-cost.zh.md)

Opening a panel with a long page below it takes about half the work it did. The search palette and selects also start faster. Every animation looks and lasts the same.

## Details

- While an accordion, a fold, a tool call or a tab box changes height, the content below it moves as whole blocks instead of being redrawn element by element.
- The search palette no longer restyles all its rows just after it opens, and a select no longer restyles its options while its popup is placed.
