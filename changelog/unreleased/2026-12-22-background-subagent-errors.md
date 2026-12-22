# Failures of background subagents are recorded

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `library/platform`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-22-background-subagent-errors.zh.md)

- Failed model requests, tool failures and failed compactions of a subagent running in the background are now recorded as errors of that subagent's own Agent and Session. Before this, only the failures of a subagent its parent was still waiting for were recorded.
