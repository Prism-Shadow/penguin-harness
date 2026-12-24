# An open page goes to the sign-in page when its login ends

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2431](https://github.com/Prism-Shadow/penguin-harness/pull/2431)

[中文版](2026-12-22-signed-out-page.zh.md)

When a login expired or was ended on the server while its page was open and in use, the page kept saying "network error" until the window was left and returned to. It now goes to the sign-in page at once.
