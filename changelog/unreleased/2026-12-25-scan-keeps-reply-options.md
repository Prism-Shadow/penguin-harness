# Connecting a bot by scanning keeps the reply options you set

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `messaging`, `web`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2493](https://github.com/Prism-Shadow/penguin-harness/pull/2493)

[中文](2026-12-25-scan-keeps-reply-options.zh.md)

In Remote control, a reply option changed before a QQ or WeChat code was scanned went back to its old setting once the scan finished. If you had turned Markdown off, for example, it was on again. The options now stay as you set them, and Save stores them.
