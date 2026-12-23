# Commands answer when they end, and every tool call ends

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `docs`
- **PR:** [#2373](https://github.com/Prism-Shadow/penguin-harness/pull/2373)

[中文版](2026-12-22-command-end-and-call-bounds.zh.md)

A command's result returns as soon as the command and its output have ended. Before, every command waited another 50 ms for output that could no longer come, 500 ms on Windows.

## Details

- `exec_command` and `input_command` wait after the exit only when a background child still holds the output pipes, for at most the time they waited before. On a loaded server, output that arrives at the end of that wait is no longer lost.
- What a command leaves running in its process group is still told to end 50 ms after the command, so a server that detaches itself (`setsid server &`) has the time it had before. No signal goes to a group whose id may belong to another program by then.
- `edit_file` with `replace_all` over thousands of places builds its diff in one pass over the file. 10,000 places took 19 s, during which the server answered nobody, and take under 20 ms now.
- A background command whose unread output is over the 1 MiB cap no longer costs a copy of all of it for every line it prints: 5,000 lines took 0.9 s of the server's CPU time and take 0.07 s now.
- A tool that does not return within 5 seconds of an interrupt or a timeout is left behind, and the call ends with what it had produced. Before, such a tool held the turn, and the interrupt, for good. A file tool left behind this way changes no file any more.
- `write_file` and `edit_file` that are interrupted before their file is replaced leave it as it was.
- A disk that does not answer holds up only the calls that use it. Before, four such calls blocked all file work of the server. The file tools now use at most three of its four file threads. When none of them comes back for two seconds, file work moves to a helper process per Session until one does.
- Under a sandbox, a stopped or timed-out read ends at once, and a stopped call or an aborted image download no longer fails the file operations of other calls.
- A call that waits for an MCP server whose connection is cancelled ends as a failed call instead of breaking off without an output.
- A caller that leaves the stream of `executeTool` early stops the tool.
- `executeTool` is taken apart into `environment/execution/`: the output window, the running call and its bounds, and the outcome. The outputs are the same to the byte.
