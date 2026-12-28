# A Session created without an approval mode takes its Project's

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `server`, `web`, `cli`, `docs`
- **PR:** [#2417](https://github.com/Prism-Shadow/penguin-harness/pull/2417), [#2342](https://github.com/Prism-Shadow/penguin-harness/pull/2342)

[中文版](2026-12-22-project-approval-default.zh.md)

A create request that names no approval mode started the Session on the default sandbox preset's mode, or on `allow-all`, even in a Project whose new chat defaults set another one. The server now applies the Project's `[default_chat].approval_mode` first, then the preset's mode while the sandbox is on, then `allow-all`.

## Details

- A mode named in the request still wins.
- A new-chat page left open sent the mode it had read when it opened. It now says which default it showed (`shownApprovalMode`, new in the create request), and the server starts the Session with the stricter of that and the current default. A Session never asks less than its page showed. On another machine the page names the mode it shows.
- `penguin run` and `penguin chat` without `--approve` follow the Project's mode. Without `--approve` and without a terminal to ask on, `penguin run` stops at the first call that needs an approval, says so and exits 1. So does `penguin chat` with a new chat from a pipe. With `--background` or `--timeout 0`, `penguin run` starts nothing. A script that has to run unasked in such a Project passes `--approve allow-all`.
- `penguin session input -m` into a Session that asks stops the same way without a terminal. A run it only steered goes on, with the call left for someone in the Web App.
- Organization Sessions, scheduled tasks and workbench Sessions start as before, and so do Sessions of the Agent API and of plugin tasks, which name their own mode.
- A Project whose config cannot be read creates no Session, instead of one without its mode.
