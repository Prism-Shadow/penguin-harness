# Costs show at most three decimals; below a tenth of a cent they read `<$0.001`

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `web`, `cli`
- **PR:** [#2170](https://github.com/Prism-Shadow/penguin-harness/pull/2170)

[中文版](2026-12-11-cost-three-decimals.zh.md)

Every cost on screen and in the CLI now carries at most three decimals. A charge such as `$0.0009428` was finer than anyone reads a bill; it now shows `<$0.001`.

## Details

- `formatMoney` (Web App, plugins through `useFormatMoney`) and `formatUsd` (CLI: `penguin cost`, `penguin org …`) share one rule: ≥100 rounds to an integer, ≥1 uses two decimals, otherwise three (`$0.123`, `$0.002`). Zero is `$0`. A nonzero amount whose magnitude is below 0.001 in the display currency reads `<$0.001` / `<¥0.001` (a negative one `>-$0.001`), so a real charge never reads as zero.
- The tier is chosen from the rounded figure: `$0.9996` reads `$1.00` and `$99.996` reads `$100`.
- The CLI previously printed four decimals at every magnitude (`$1.5000`); it now matches the Web App (`$1.50`).
- The chat footer's narrow-screen cost variant (two significant digits) is gone: the one format is already short at every width.
