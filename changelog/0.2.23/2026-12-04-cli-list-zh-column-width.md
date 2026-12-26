# A Chinese title took the same room in `penguin session ls` as an English one

- **Date:** 2026-12-04
- **Type:** fix
- **Scope:** `cli`, `library/cli`, `library/agent`, `browser-automation`
- **PR:** [#2052](https://github.com/Prism-Shadow/penguin-harness/pull/2052)

[中文版](2026-12-04-cli-list-zh-column-width.zh.md)

`penguin session ls` cut a long title to 40 terminal columns, `penguin agent ls` cut a description to 60, and `penguin browser tabs` cut a page title to 60. Before, the cut counted characters, so a Chinese title kept 40 characters and took 80 columns. The table then ran past a 120-column window and wrapped. An English title was cut where it had been.

CLI tables began counting every emoji as two columns. Before, an emoji such as `🚀` or `✅` counted as one and a ZWJ sequence such as `👨‍💻` as three, so a cell with one pushed the columns after it out of line. A cut no longer split an emoji sequence.
