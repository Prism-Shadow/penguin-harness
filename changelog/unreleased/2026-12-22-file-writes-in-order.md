# A call sees the file writes before it, and edits keep what others save

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `docs`
- **PR:** [#2376](https://github.com/Prism-Shadow/penguin-harness/pull/2376)

[中文版](2026-12-22-file-writes-in-order.zh.md)

When a model asks for several calls at once, a read, a command or another edit now works on the result of the edit written before it. The calls of a turn still run side by side otherwise.

## Details

- `edit_file` and `write_file` start after the earlier calls of the turn that read or write the same path with a file tool, and `read_file` after earlier writes of its path. Commands, MCP tools and subagents start after all earlier file writes. Nothing waits for a command. The wait does not count against a tool's `timeoutMs`, and an interrupt ends it.
- `edit_file` keeps what a command or an editor saves while the edit is under way: it starts over from the saved content instead of writing over it.
- `read_file` reads a file once instead of three times or more. A file that is replaced meanwhile shows as one version, never as parts of two.
- Under a sandbox, an image download that is aborted or times out no longer fails the file operations of other calls.
