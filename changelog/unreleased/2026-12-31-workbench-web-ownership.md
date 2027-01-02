# Open an Agent's Workbenches through the App Center route

- **Date:** 2026-12-31
- **Type:** refactor
- **Scope:** `library/workbench`, `library/workspace`, `library/session`, `packages/web`
- **PR:** [#2627](https://github.com/Prism-Shadow/penguin-harness/pull/2627)

[中文版](2026-12-31-workbench-web-ownership.zh.md)

The App Center took over the Agent directory at `/apps?workbenches=…`, window identity, and the return from full screen. The Workspace now renders that directory through the same route as the grid. Workbench updates reach the Agent list through the existing user event stream, including when no app window is open.
