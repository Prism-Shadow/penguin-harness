# A message never runs looser than the permission button showed

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `server`, `web`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2388](https://github.com/Prism-Shadow/penguin-harness/pull/2388)

[中文版](2026-12-23-message-permission-shown.zh.md)

The permission button shows a new pick while it is still being saved. A message sent in that moment ran under the old, looser permission if the change then failed. The message now carries what the button showed, and the conversation is made at least as strict before anything runs.

This covers the approval mode and the sandbox, for a new task, the queue, an interrupt, a goal, and a message to a running task or a subagent. It also holds when another window has loosened the conversation since. If the change could not be saved, the button shows what the conversation is really on. In the API it is `noLooserThan` on `POST /api/sessions/:sessionId/tasks`, `/steer` and `/subagents/:childSessionId/message`.
