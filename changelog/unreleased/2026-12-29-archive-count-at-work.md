# The count before an archive says how many chats are at work

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `workspace`, `session`, `server`, `docs`

[中文版](2026-12-29-archive-count-at-work.zh.md)

`GET /api/projects/:projectId/sessions/archive?workspaceGroup=` also says how many of the counted chats run (`running`) and how many wait for an approval (`waiting`). Archiving stops neither, so a client can say so before it asks.
