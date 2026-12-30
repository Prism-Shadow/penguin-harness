# An app's history no longer says that a file was deleted when it couldn't be read

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/workbench`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2452](https://github.com/Prism-Shadow/penguin-harness/pull/2452)

[中文版](2026-12-24-workbench-history-unread-files.zh.md)

If a file of an app couldn't be read at the moment the app was loaded, the app's history recorded a version without it, as if you had deleted it. Going back to that version would have removed the file. Such a version is no longer recorded.

The app still loads, and the server's log names the file. The next load that can read everything records the version.
