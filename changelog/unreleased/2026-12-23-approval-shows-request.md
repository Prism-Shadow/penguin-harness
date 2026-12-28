# The approval prompt shows the whole tool call

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `session`, `server`, `web`, `cli`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2435](https://github.com/Prism-Shadow/penguin-harness/pull/2435)

[中文版](2026-12-23-approval-shows-request.zh.md)

The card in the Web App and the prompt in the terminal show the whole tool call they ask about, every argument with its lines and blanks, before it can be approved. They showed a one-line preview before.

## Details

- Commands and texts keep their lines, blanks and tabs. In the Web App a box of more than 16 lines (8 when the card has several) scrolls, says how many lines are below and opens to its full length. The terminal prints everything, with line numbers for a text that needs more than one row, and says when the call is longer than the window. With `--json` it all goes to stderr, with the question; stdout carries the result alone.
- `penguin run` and `penguin session input` ask where the question is seen. When the output goes to a file or through `tee`, the call and the question appear on stderr or in the terminal itself. If no terminal can show it, the call is denied. `penguin chat` with its output redirected takes no bare Enter for an answer.
- In the terminal, a row that continues the one above it starts with `|`, which sets the call apart from the prompt's own lines.
- What a model or a tool writes reaches the terminal without escape sequences and other control characters; colours stay.
- Invisible characters, and those that change the reading direction, appear as marks and are counted. The terminal's one-line labels name control characters and those that change the direction.
- When a call gives an argument twice, the tool gets the last value. The prompt and the one-line labels show that one, and the prompt points out the repetition.
- The server checks the paths of `read_file`, `write_file` and `edit_file` and the `workdir` of `exec_command` against the Session's Workspace, following links. `approval_request` carries those that lead outside as `outside`. What a command itself touches is not checked.
- In the Web App a click, a tap or a key answers only a question that has stood in one place for 0.7 seconds. A press that comes too early decides nothing; the card shows a ring and takes the focus. If the card begins just above what is in sight, the first press brings it into view.
- The paths are checked again when the call is allowed. If one has come to lead outside since, the call does not run and is asked again.
- The check does not hold up the server. A path whose disk does not answer within a second is shown as not checked. On Windows a network share or a device path is named as outside without being opened.
- `GET …/approvals` carries `outside` too, and **Try it** shows it.
- In the Web App these notes stand next to the buttons. When the start of a tall card is out of sight, **Starts above** next to the buttons brings it into view. On a narrow window the **Shortcuts** button makes way for a waiting card.
- The model's description of a call stands under the call, marked as the agent's. The row over the card still carries it as its label.
- MCP server rows, and the prompt before a plugin installs one, quote an argument that contains blanks. That prompt no longer leaves out arguments that are not text.
- **Try it** in an agent's **API** tab marks the same characters.
- `@prismshadow/penguin-core/interfaces` exports `readToolRequest`, `visibleLines` and `commandLine`; `@prismshadow/penguin-ui` exports `ExactText`.
