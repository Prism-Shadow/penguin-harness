# Deleting a workspace archives the chats it told you about

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`, `server`, `session`, `workspace`, `docs`

[中文版](2026-12-25-workspace-delete-count.zh.md)

The question before **Delete workspace** counts the workspace's chats at that moment. Before, the number came from the sidebar, whose list stands still while the pointer is on it: a workspace with 8 chats could be announced with 4. A chat that comes in while the question is open is no longer archived with the others. It stays, the workspace stays with it, and the message afterwards says so. A connected machine that is too old to count still shows the sidebar's number and archives everything in the workspace.
