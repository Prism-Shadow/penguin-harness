# A message sent again under its key is taken once

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `session`, `platform`, `server`, `docs`

[中文版](2026-12-29-message-key.zh.md)

When the connection ends before the server has answered, the sender cannot know whether its message arrived. A message can now carry a key: sent again under it, it starts nothing, and the first answer comes back.

## Details

- `messageKey` goes into the bodies of `POST /api/sessions/:sessionId/tasks`, `/steer` and `/subagents/:childSessionId/message`. In `POST /api/projects/:projectId/agents/:agentId/sessions` it names the first message: the same request again returns the Session made the first time.
- `GET /api/sessions/:sessionId/sent/:messageKey` says whether a message was taken, and waits for one that is still being taken in.
- A refused message frees its key. The keys are kept in memory. After a restart, the server still knows a message that no run has recorded.
