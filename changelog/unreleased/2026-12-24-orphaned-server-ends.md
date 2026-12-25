# A server left behind by the program that started it ends by itself

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2471](https://github.com/Prism-Shadow/penguin-harness/pull/2471)

[中文版](2026-12-24-orphaned-server-ends.zh.md)

When the program that started a PenguinHarness server and read its output died, the server no longer answered, kept a processor core busy and held its data root, so no other server could start on it. With the next line it writes it now shuts down as on a normal quit: running work is stopped and saved, and the data root is free again.

## Details

- The server notices with the next line it writes, for example at the next request. It exits with code 1, so a service manager set to restart after a failure starts it again.
- Servers that write to a file go on as before. The ones the `penguin` command starts in the background and the ones on other machines do.
