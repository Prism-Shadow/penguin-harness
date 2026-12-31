# A chat whose folder was deleted says so and leads on

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `server`
- **PR:** [#2517](https://github.com/Prism-Shadow/penguin-harness/pull/2517), [#2400](https://github.com/Prism-Shadow/penguin-harness/pull/2400)

[中文版](2026-12-22-chat-whose-folder-is-gone.zh.md)

When the folder a chat works in no longer exists, a line over the message box names it for as long as that's true, with its whole path on hover. "New chat in another folder" opens the folder picker and starts a new chat there with the text, quotations, skills and files that were in the box. Sending used to show an English message for a few seconds, and nothing led on.

## Details

- The line is there when the chat opens, before anything is sent, and goes by itself when the folder is back. An organization's desk has no button: its folder is set in the organization's chart.
- A folder that may not be read, or is on a drive that isn't connected, is not called gone. The Files panel says the same, where it showed an internal error.
- `POST /api/sessions/:id/files/stat` answers `workspaceTrouble` (`missing`, `locked` or `unplugged`), and so do the `details` of a message refused for the folder. The Files routes answer 404 `workspace_locked` or `workspace_unplugged` beside `workspace_missing`.
