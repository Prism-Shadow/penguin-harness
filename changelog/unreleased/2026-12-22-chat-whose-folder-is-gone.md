# A chat whose folder was deleted says so and leads on

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `server`

[中文版](2026-12-22-chat-whose-folder-is-gone.zh.md)

When the folder a chat works in no longer exists, a line over the message box names it for as long as that's true, with its whole path on hover. "New chat in another folder" opens the folder picker and starts a new chat there with the text, skills and files that were in the box. Sending used to show an English message with the path cut off, gone after a few seconds, and nothing led on.

## Details

- The line is there when the chat opens, before anything is sent, and, when the folder goes while the chat is open, as soon as somebody comes back to the window or a message is refused. It goes by itself when the folder is back.
- A folder that may not be read, or is on a drive that isn't connected, is not called gone: the line says which of the two it is.
- A chat keeps its folder for good, so the way on is a new chat. The old one stays readable.
- `POST /api/sessions/:id/files/stat` answers `workspaceTrouble` (`missing`, `locked` or `unplugged`) when the folder itself can't be used. Resuming a chat in it is refused as `workspace_missing`, `workspace_locked` or `workspace_unplugged`, no longer as `session_unrecoverable`.
- The Files panel says the same in the interface's language.

## Compatibility

A client of the API that waits for `session_unrecoverable` when a chat's folder can't be used now gets one of the three codes above, with the same status 409. Nothing in this repository read the old one there, and the other cases of `session_unrecoverable` keep it.
