# Saving a reply option no longer restarts a running bot

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `messaging`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2486](https://github.com/Prism-Shadow/penguin-harness/pull/2486)

[中文版](2026-12-25-messaging-save-keeps-bot.zh.md)

With remote control on, every save disconnected the bot and connected it again, even when only a reply option had changed. Now the bot restarts only when its credentials change. Reply options apply from the next reply, as before.
