# The terminal shows the whole call it asks about

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `cli`, `session`

[中文版](2026-12-30-terminal-whole-call.zh.md)

Before `penguin run`, `penguin session input` and `penguin chat` ask whether a tool call may run, they print the call whole. Before, you saw one line of it: a command of several lines was joined, a long text cut and a path shortened.

## Details

- Every argument stands under its own name, for every tool. A text that needs more than one row has line numbers, and nothing is cut. When the call is longer than the window, the last line before the prompt says how many lines it has.
- The agent's own description comes after the call, marked as its word.
- Next to the prompt you read when a path leads outside the Workspace, and when an argument was given more than once: only the last value counts. The one-line label above the call names that value too.
- Characters you would not see are printed as marks such as `<U+200B>`, and counted.
- Of the control characters in replies, thoughts and tool output, the terminal gets only colours, tabs and line ends.
