# Text typed while a second window opens is no longer lost

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2476](https://github.com/Prism-Shadow/penguin-harness/pull/2476)

[中文版](2026-12-24-typed-words-two-windows.zh.md)

An unsent message typed in one window while another window of the app was still opening could disappear, or fall back to its older text, at the next reload. A window that opens now leaves alone what was typed or changed in another window of the same browser in the meantime, settings included. Edits still waiting to be sent to the account are now remembered for every window, also after one of them has closed.
