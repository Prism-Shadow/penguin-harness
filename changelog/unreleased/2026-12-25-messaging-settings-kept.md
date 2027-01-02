# A bot's settings in Remote control no longer interrupt it or get lost

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `messaging`, `web`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2486](https://github.com/Prism-Shadow/penguin-harness/pull/2486), [#2493](https://github.com/Prism-Shadow/penguin-harness/pull/2493), [#2494](https://github.com/Prism-Shadow/penguin-harness/pull/2494)

[中文版](2026-12-25-messaging-settings-kept.zh.md)

- Saving a reply option no longer disconnects a running bot. It restarts only when its credentials change. Reply options apply from the next reply, as before.
- A reply option changed before a QQ or WeChat code is scanned stays as you set it, and Save stores it. Before, it went back to its old setting once the scan finished.
- Turning a bot off changes only the connection. A new secret, an address or reply options you haven't saved yet stay on the form, and Save stores them. Before, they were cleared.
