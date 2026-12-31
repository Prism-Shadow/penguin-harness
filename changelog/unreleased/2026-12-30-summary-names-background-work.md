# After a summary, the Agent still knows what runs in the background

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2598](https://github.com/Prism-Shadow/penguin-harness/pull/2598), [#2031](https://github.com/Prism-Shadow/penguin-harness/pull/2031)

[中文版](2026-12-30-summary-names-background-work.zh.md)

When a full conversation was summarized, a dev server or subagent that was still running could drop out of the Agent's memory: whether its id survived was up to the summary. The text that opens the new context now lists every running background command and subagent with its id, so the Agent can read its output, send it input or stop it.
