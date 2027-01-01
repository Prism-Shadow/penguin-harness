# Preview files in place with an installed Workbench

- **Date:** 2026-12-31
- **Type:** feature
- **Scope:** `library/workspace`, `library/workbench`
- **PR:** [#2623](https://github.com/Prism-Shadow/penguin-harness/pull/2623)

[简体中文](2026-12-31-files-workbench.zh.md)

Selecting a file in a Session now opens it inside Files when exactly one enabled Workbench page on the current Agent handles its extension. Switch to Original to see the source. Files keeps its built-in preview when no page matches, several match, or you have an unsaved edit.

The preview runs on a separate site and receives a read-only copy of the selected file. It cannot use the host SDK to write back.
