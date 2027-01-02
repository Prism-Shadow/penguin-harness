# A message sent as the Agent finishes no longer waits forever

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `library/platform`
- **PR:** [#2381](https://github.com/Prism-Shadow/penguin-harness/pull/2381)

[中文版](2026-12-22-queued-message-race.zh.md)

A message sent with a composer switch on (such as Plan mode) while the Agent was working is queued once the switch's hook has answered. When the run ended in that moment, the message stayed in the queue of an idle conversation, and reports of background tasks waited behind it. The message now starts at once. The same goes for a message sent to interrupt the run.
