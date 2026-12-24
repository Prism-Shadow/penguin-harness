# Adding the penguin command keeps Chinese folders in the user PATH

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2458](https://github.com/Prism-Shadow/penguin-harness/pull/2458)

[中文版](2026-12-23-desktop-user-path-chinese-folders.zh.md)

Kept folders with Chinese or other non-ASCII names intact when the installed Windows app adds the `penguin` command to the user's PATH.

## Details

- Read the PATH from the registry as UTF-8. On a system whose console uses another code page, such as GBK, `D:\软件\bin` used to be read as unreadable characters and written back that way.
- Left the PATH untouched and reported a failure whenever it could not be read in full. A registry query that did not run used to count as an empty PATH.
