# A chat whose folder was deleted says so and leads on

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `server`

[中文版](2026-12-22-chat-whose-folder-is-gone.zh.md)

When the folder a chat works in no longer exists, a line over the message box names it for as long as that's true, with its whole path on hover. "New chat in another folder" opens the folder picker and starts a new chat there with the text, skills and files that were in the box. Sending used to show an English message with the path cut off, gone after a few seconds, and nothing led on.

## Details

- The line is there when the chat opens, before anything is sent, and comes too when the folder goes while the chat is open. It goes by itself when the folder is back.
- A chat keeps its folder for good, so the way on is a new chat. The old one stays readable.
- `POST /api/sessions/:id/files/stat` answers `workspaceMissing: true` when the folder itself is gone. Resuming a chat whose folder is gone is refused as `workspace_missing`, no longer as `session_unrecoverable`.
- The Files panel says in the interface's language that the folder is gone.
