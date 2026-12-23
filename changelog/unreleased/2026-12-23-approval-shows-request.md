# The approval prompt shows the whole tool call

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `session`, `server`, `web`, `cli`, `agent`, `plugin`, `platform`

[中文版](2026-12-23-approval-shows-request.zh.md)

A tool call that waited for approval was shown as a one-line preview under the model's own description of it: lines were joined, blanks collapsed, long texts cut and paths shortened. Now the card in the Web App and the prompt in the terminal show every argument whole before the call can be approved, and what runs leads the card.

## Details

- Commands and texts keep their lines, blanks and tabs. In the Web App a box of more than 16 lines (8 when the card has several; a command keeps 16) scrolls, says how many lines are below and opens to its full length. The terminal prints everything, with line numbers for a text that needs more than one row, and says when the call is longer than the window. With `--json` it all goes to stderr, with the question; stdout carries the result alone.
- `penguin run` and `penguin session input` ask where the question is seen. When the output goes to a file or through `tee`, the call and the question appear on stderr or in the terminal itself. If no terminal can show it, the run stops as it does without one. `penguin chat` with its output redirected takes no bare Enter for an answer.
- In the terminal, a row that continues the one above it starts with `|`, so nothing the model wrote looks like a line of the prompt.
- What a model or a tool writes reaches the terminal without escape sequences and other control characters; colours stay. Such a sequence could hide the call before.
- Characters nobody would see, and those that change the reading direction, appear as marks and are counted. The terminal's one-line labels name control characters and those that change the direction.
- When a call gives an argument twice, the tool gets the last value. The prompt shows that one and points out the repetition; the one-line labels showed the first.
- The server checks the paths of `read_file`, `write_file` and `edit_file` and the `workdir` of `exec_command` against the Session's Workspace, following links. `approval_request` carries those that lead outside as `outside`. What a command itself touches is not checked.
- In the Web App a click, a tap or a key answers only a question that has stood in one place for 0.7 seconds. The second press of a double click therefore never answers the next question, which can come up in the same place. A press that comes too early decides nothing; the card shows a ring, and a click also moves the focus to it. A key pressed from the message box leaves the focus there. If the card begins just above what is in sight, the first press brings it into view.
- The paths are checked again when the call is allowed. If one has come to lead outside since, the call does not run and is asked again.
- In the Web App these notes stand next to the buttons. When the start of a tall card is out of sight, **Starts above** next to the buttons brings it into view.
- The model's description of a call was the card's title. It now stands under the call, small and marked as the agent's; a long one scrolls in three lines.
- The approval keys wait until every argument has been in view to its end, not only the command. Of a file's content its start is enough: the card says how much follows.
- MCP server rows, and the prompt before a plugin installs one, quote an argument that contains blanks. That prompt no longer leaves out arguments that are not text.
- **Try it** in an agent's **API** tab marks the same characters.
- `@prismshadow/penguin-core/interfaces` exports `readToolRequest`, `visibleLines` and `commandLine`.
