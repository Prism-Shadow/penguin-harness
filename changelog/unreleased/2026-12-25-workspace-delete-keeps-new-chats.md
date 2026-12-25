# Deleting a workspace leaves chats that came in meanwhile

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`, `server`, `session`, `workspace`, `docs`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2484](https://github.com/Prism-Shadow/penguin-harness/pull/2484)

[中文版](2026-12-25-workspace-delete-keeps-new-chats.zh.md)

**Delete workspace** archives only the chats its question counted. Before, a chat that came in while the question was open, such as one a schedule started, was archived with the others and nothing said so. Now it stays, the workspace stays with it, and the message afterwards says so. The number in the question comes from the server that holds the workspace, at that moment. A connected machine that is too old to count still archives everything in the workspace.
