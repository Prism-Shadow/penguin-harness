# A chat whose folder was deleted says so and leads on

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `server`
- **PR:** [#2517](https://github.com/Prism-Shadow/penguin-harness/pull/2517), [#2400](https://github.com/Prism-Shadow/penguin-harness/pull/2400)

[中文版](2026-12-22-chat-whose-folder-is-gone.zh.md)

When the folder a chat works in no longer exists, a line over the message box names it for as long as that's true, with its whole path on hover. "New chat in another folder" opens the folder picker and starts a new chat there with the text, quotations, skills and files that were in the box. Sending used to show an English message for a few seconds, and nothing led on.

## Details

- The line is there when the chat opens, before anything is sent, and, when the folder goes while the chat is open, as soon as somebody comes back to the window or a message is refused. It goes by itself when the folder is back.
- A folder that may not be read, or is on a drive that isn't connected, is not called gone: the line says which of the two it is. The chat goes on without the files of a folder that may not be read, as before.
- In an organization's desk the line has no button: its folder is set in the organization's chart.
- Files that waited in New chat without any words become a draft of their own when a chat hands its box over.
- A chat keeps its folder for good, so the way on is a new chat. The old one stays readable.
- `POST /api/sessions/:id/files/stat` answers `workspaceTrouble` (`missing`, `locked` or `unplugged`) when the folder itself can't be used. A message to a chat whose folder can't be reached is refused with the codes it had (`session_unrecoverable`, or `workspace_missing` for a chat that never ran); `details.workspaceTrouble` now says why. The Files routes answer 404 `workspace_locked` or `workspace_unplugged` beside `workspace_missing`.
- The Files panel says the same, also for a folder it can't read, where it showed an internal error.
