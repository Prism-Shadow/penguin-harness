# Task Manager says "Copied" only when the text reached the clipboard

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `task-manager`
- **PR:** [#2462](https://github.com/Prism-Shadow/penguin-harness/pull/2462)

[中文版](2026-12-23-task-manager-copy-result.zh.md)

Made **Copy session ID**, **Copy command** and **Copy PID** in Task Manager work on a page opened over plain HTTP.

## Details

- Copied through the same path as the other Copy buttons of the Web App, which has a fallback for pages where the browser offers no clipboard. Such a page used to say the text was copied with nothing on the clipboard.
- Showed "Copied" only after the copy went through.
