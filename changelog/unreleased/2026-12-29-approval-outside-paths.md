# An approval names the paths that lead outside the workspace

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `core`, `session`, `server`, `amsp`

[中文版](2026-12-29-approval-outside-paths.zh.md)

An approval request now says which paths of the call lead outside the Session's workspace, with links followed.

## Details

- The server checks the paths of `read_file`, `write_file` and `edit_file` and the `workdir` of `exec_command`. The event `approval_request` carries those that lead outside as `outside`, and so does each call listed by `GET …/sessions/:sessionId/approvals`. What a command itself touches is not checked.
- The paths are checked again when the call is allowed. If one has come to lead outside since, the call does not run and is asked again.
- The client of `@prismshadow/amsp` answers a call that is asked again. It no longer waits for the callback once somebody else has answered or the subagent that asked was stopped.
- `@prismshadow/penguin-core/interfaces` exports `readToolRequest`, `visibleLines` and `commandLine`, which give every argument of a call whole, with marks for characters that cannot be seen.
