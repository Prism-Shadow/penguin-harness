# File writes keep their place in a turn, and lose no other change

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `docs`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-22-file-writes-in-order.zh.md)

When a model asks for several calls at once, an edit now lands on the result of the command or edit written before it, and a read shows the edit written before it. The calls of a turn still run side by side otherwise.

## Details

- `edit_file` and `write_file` start after the earlier calls of the turn that may write any file (`exec_command`, `input_command` with input, MCP tools with the `rw` permission) and after earlier file-tool calls on the same path. `read_file` starts after earlier writes of its path, and commands, MCP tools and subagents after all earlier file writes. The wait does not count against a tool's `timeoutMs`, and an interrupt ends it.
- `edit_file` keeps what an editor or a background command saves while the edit is under way: it starts over from the saved content instead of writing over it.
- `read_file` reads a file once instead of three times or more. A file that is replaced meanwhile shows as one version, never as parts of two.
- Under a sandbox, an image download that is aborted or times out no longer fails the file operations of other calls.
