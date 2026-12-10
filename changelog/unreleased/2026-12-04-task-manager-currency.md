# The Task Manager showed its total cost in the currency the viewer chose

- **Date:** 2026-12-04
- **Type:** fix
- **Scope:** `web`, `web-plugin`, `task-manager`
- **PR:** [#2053](https://github.com/Prism-Shadow/penguin-harness/pull/2053)

[中文版](2026-12-04-task-manager-currency.zh.md)

The Task Manager page's total cost followed the display currency in Settings, as every other cost in the Web App did. Before, it always read in dollars: with CNY chosen, a machine total of $1.50 read `$1.50` where the rest of the app said `¥10.50`. Its decimals matched the rest of the app too: `$150.00` read `$150` and `$0.50` read `$0.5000`, and a total below a tenth of a cent kept four significant digits, such as `$0.0000123`, instead of reading `$0.0000`.

A plugin's web half could format money the same way through `useFormatMoney()` from `@prismshadow/penguin-web-plugin`, which re-rendered the caller when the currency changed.
