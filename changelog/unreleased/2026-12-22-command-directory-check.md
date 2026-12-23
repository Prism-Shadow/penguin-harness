# A lost Workspace no longer stops the whole server

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2392](https://github.com/Prism-Shadow/penguin-harness/pull/2392)

[中文版](2026-12-22-command-directory-check.zh.md)

When a Session's directory is on a disk that no longer answers, such as a lost network mount, `exec_command` holds up only that Session. Before, one such command stopped the server for everybody until it was restarted.

## Details

- `exec_command` looks at the directory it starts in without blocking the server. The checks and their messages are the same.
- The commands of a turn still start in the order the model gave them, so a command behind one that waits for its directory waits too.
- A command that is interrupted while it waits for the directory does not start.
- The Session itself still waits until the disk is back. When four calls hang on such a disk, in all Sessions together, commands of every Session wait as well, like all other file work of the server.
