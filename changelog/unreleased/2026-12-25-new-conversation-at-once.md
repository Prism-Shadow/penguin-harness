# A conversation started elsewhere is in the sidebar at once

- **Date:** 2026-12-25
- **Type:** perf
- **Scope:** `server`, `web`, `library/session`, `docs`

[中文版](2026-12-25-new-conversation-at-once.zh.md)

A conversation started in the CLI, in another window or on a connected machine appears in the sidebar with the notice of its creation. Before, the notice made the Web App read the whole list again, and the row waited for that answer.

## Details

- `session_created` carries the new Session as `session` when a person opened it (`source` is `user`). A machine on an older version does not send it; its notice still has the list read again.
- After lost events, the list is still read again as a whole.
