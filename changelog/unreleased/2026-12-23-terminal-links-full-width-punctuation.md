# Terminal links next to Chinese punctuation open the right address

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `terminal`
- **PR:** [#2460](https://github.com/Prism-Shadow/penguin-harness/pull/2460)

[中文版](2026-12-23-terminal-links-full-width-punctuation.zh.md)

Ended a link in the terminal at the full-width punctuation around it.

## Details

- Opened `http://localhost:5173/` from output such as `服务已启动：http://localhost:5173/，按 Ctrl+C 退出`. The comma and the word after it used to be part of the address.
- Made `http://localhost:5173，按 Ctrl+C 退出` a link too. An address that ended at its port was not clickable before such a mark.
- Kept Chinese and other letters inside an address, such as `https://a.co/wiki/中文`.
