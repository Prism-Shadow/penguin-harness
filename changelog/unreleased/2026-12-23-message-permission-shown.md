# A message never runs looser than the permission button showed

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `server`, `web`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2388](https://github.com/Prism-Shadow/penguin-harness/pull/2388)

[中文版](2026-12-23-message-permission-shown.zh.md)

The permission button shows a new pick while the change is still being saved. If you pressed Enter in that moment and the change then could not be saved, the message ran under the old, looser permission. Now the message says what the button showed, and the conversation is as strict as that before anything runs.

## Details

- It covers the approval mode and the sandbox, for every way to send: a new task, the queue, an interrupt, a goal, a message to a running task and one to a subagent. A chat started with `/agent` or `/model` also takes over what the button shows.
- It also holds when another window has loosened the conversation since: the stricter of the two stays.
- When the change was saved in time, the message already followed it.
- If the change could not be saved, the button shows what the conversation is really on.
- API: `noLooserThan` in the bodies of `POST /api/sessions/:sessionId/tasks`, `/steer` and `/subagents/:childSessionId/message`.
