# A message can say which permission its sender was shown

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `session`, `server`, `docs`

[中文版](2026-12-29-message-permission-shown.zh.md)

A request that creates a Session or sends a message can now carry `noLooserThan`, the permission its sender's page showed. The Session starts with that or something stricter, and a message reaches a run only once the Session is as strict as that.

## Details

- It covers the approval mode, file access and network. The stricter of the two always holds, so it never loosens a Session.
- It is taken by `POST /api/projects/:projectId/agents/:agentId/sessions`, and by `POST /api/sessions/:sessionId/tasks`, `/steer` and `/subagents/:childSessionId/message`. For a subagent's message it is the parent's permission.
- A level this server cannot enforce is refused with `400` `sandbox_unsupported`, and the message goes nowhere.
- `shownApprovalMode` still works when a Session is created, as the older name of `noLooserThan.approvalMode`.
