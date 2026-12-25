# A tool call never gets the id of an earlier one that was stopped

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[中文版](2026-12-23-call-ids-after-reload.zh.md)

Some models, Gemini among them, give a tool call the function's name as its id, and PenguinHarness numbers the repeats. After a restart, or when a stopped subagent got a new message, a call that had been stopped at its approval question was not counted. The next call got the same id, and a late "Allow" for the old call could run the new one. Every recorded call is now counted.
