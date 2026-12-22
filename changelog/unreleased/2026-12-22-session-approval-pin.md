# A Session created without an approval mode takes its Project's

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `server`, `cli`, `docs`

[中文版](2026-12-22-session-approval-pin.zh.md)

A create request that names no approval mode started the Session on the default sandbox preset's mode, or on `allow-all`, even in a Project whose new chat defaults set another one. The server now applies the Project's `[default_chat].approval_mode` first, then the preset's mode while the sandbox is on, then `allow-all`.

## Details

- A mode named in the request still wins.
- `penguin run` and `penguin chat` without `--approve` follow the Project's mode. A script that has to run unasked in such a Project passes `--approve allow-all`.
- Organization Sessions, scheduled tasks and workbench Sessions start as before, and so do Sessions of the Agent API and of plugin tasks, which name their own mode.
- A Project whose config cannot be read creates no Session, instead of one without its mode.
- `penguin run` and `penguin chat` inside an agent took the plain defaults when the calling Session could not be read. The new Session then asks before every tool call, unless `--approve` names a mode or the server does not know the calling Session.
