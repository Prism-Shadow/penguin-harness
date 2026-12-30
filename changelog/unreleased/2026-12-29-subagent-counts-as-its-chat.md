# A chat stays when its subagent was used, also after a restart

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `platform`, `docs`

[中文版](2026-12-29-subagent-counts-as-its-chat.zh.md)

A message to a subagent counts as activity of its chat, which then moves up in the list and is left alone by a delete that names an earlier time. After a restart of the server this was forgotten until the chat itself was opened again. The API docs now also describe `failed`, and a filter's `limit`, of `POST /api/me/archived-sessions/delete`.
