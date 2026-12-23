# A lost Workspace no longer stops the whole server

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-22-command-directory-check.zh.md)

When a Session's directory is on a disk that no longer answers, such as a lost network mount, `exec_command` holds up only that Session. Before, one such command stopped the server for everybody until it was restarted.

## Details

- `exec_command` looks at the directory it starts in without blocking the server. The checks and their messages are the same.
- A command that is interrupted while it waits for the directory does not start.
- The Session itself still waits until the disk is back.
