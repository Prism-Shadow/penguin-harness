# The approval prompt shows the whole tool call

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `session`, `server`, `web`, `cli`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2435](https://github.com/Prism-Shadow/penguin-harness/pull/2435)

[中文版](2026-12-23-approval-shows-request.zh.md)

The card in the Web App and the prompt in the terminal show the whole tool call before it can be approved, every argument with its lines and blanks. They showed a one-line preview before.

## Details

- A long call scrolls inside its box on the card, which says how many lines are below and opens to full length. The terminal prints everything, numbers the lines of longer texts, and says when the call is longer than the window.
- Characters that would not be seen, or that change the reading direction, appear as marks and are counted. An argument given twice is pointed out; the last value counts and is the one shown. The model's own description stands under the call, marked as the agent's.
- A path of `read_file`, `write_file` or `edit_file`, or a command's `workdir`, that leads outside the Workspace is pointed out next to the buttons, links followed. It is checked again when the call is allowed: if it has come to lead outside since, the call does not run and is asked again. A disk that does not answer within a second is reported as not checked. What a command itself touches is not checked.
- In the Web App a press counts only once the question has stood in its place for 0.7 seconds. An earlier one decides nothing and rings the buttons. On a narrow window the **Shortcuts** button makes way for a waiting card.
- `penguin run` and `penguin session input` ask where the question is seen: on stderr or the terminal itself when the output goes to a file or through `tee`, and always on stderr with `--json`. If no terminal can show it, the call is denied. "[approved]" and "[denied]" appear only once the server has taken the answer; otherwise the terminal says so.
- What a model or a tool writes reaches the terminal without escape sequences other than colours.
- MCP server rows, and the prompt before a plugin installs one, quote arguments that contain blanks, and no longer leave out those that are not text.
