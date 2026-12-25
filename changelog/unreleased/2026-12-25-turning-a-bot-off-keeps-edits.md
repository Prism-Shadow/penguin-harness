# Turning a bot off keeps what you typed

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `messaging`, `web`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2494](https://github.com/Prism-Shadow/penguin-harness/pull/2494)

[中文](2026-12-25-turning-a-bot-off-keeps-edits.zh.md)

In Remote control, turning a bot off cleared everything you had changed but not saved yet, such as a new secret, an address or the reply options. Now only the connection changes. Your edits stay, and Save stores them.
