# The approval prompt shows the whole tool call

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `session`, `ui`, `cli`, `docs`

[中文版](2026-12-23-approval-shows-request.zh.md)

A tool call that waited for approval was shown as a one-line preview: lines were joined, blanks collapsed, long texts cut and paths shortened. Now the card in the Web App and the prompt in the terminal show every argument whole before the call can be approved.

## Details

- Commands and texts keep their lines, blanks and tabs. In the Web App a box of more than 16 lines scrolls, says how many lines are below and opens to its full length. The terminal prints everything with line numbers and says when that is more than the window holds.
- Characters nobody would see, and those that change the reading direction, appear as marks and are counted. The terminal's one-line labels name control characters and those that change the direction.
- The server checks the paths of `read_file`, `write_file` and `edit_file` and the `workdir` of `exec_command` against the Session's Workspace, following links. `approval_request` carries those that lead outside as `outside`.
- The model's description of a call stands under the call, marked as the agent's.
- MCP server rows, and the prompt before a plugin installs one, quote an argument that contains blanks. That prompt no longer leaves out arguments that are not text.
- **Try it** in an agent's **API** tab marks the same characters.
- `@prismshadow/penguin-core/interfaces` exports `readToolRequest`, `visibleLines` and `commandLine`; `@prismshadow/penguin-ui` exports `ExactText`.
