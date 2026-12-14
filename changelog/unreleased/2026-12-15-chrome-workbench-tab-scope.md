# Browser: a remote Chrome workbench opens tabs in its own Session

- **Date:** 2026-12-15
- **Type:** fix
- **Scope:** `browser-automation`
- **PR:** [#2233](https://github.com/Prism-Shadow/penguin-harness/pull/2233)
- **Issue:** [#2040](https://github.com/Prism-Shadow/penguin-harness/issues/2040)

[中文版](2026-12-15-chrome-workbench-tab-scope.zh.md)

New tabs and addresses entered with no tab open in a remote Session's Chrome workbench now belong to that workbench's Project, Session, and machine. The **New tab** button and address bar carry the workbench's scope and machine to the server, so the page joins the remote Session and is visible to its agent even when another conversation is focused.
