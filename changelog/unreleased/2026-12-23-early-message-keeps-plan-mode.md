# A message sent right after a page load keeps plan mode

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-23-early-message-keeps-plan-mode.zh.md)

With plan mode on, a message sent before the page knew what the Agent has installed went without plan mode, and nothing said so. A new conversation started that quickly also lost the setting. The message now carries every mode you turned on. If the Agent no longer has one of them, the server says so and starts nothing.
