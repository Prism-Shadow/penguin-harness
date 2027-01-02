# The report of background work survives a change of the model settings

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2419](https://github.com/Prism-Shadow/penguin-harness/pull/2419)

[中文版](2026-12-23-background-report-survives.zh.md)

After the Project's model settings are saved, a Session is loaded again with its next message. If a background command or subagent of it ended after that, its `[background_task_done]` message was lost, and the model never heard how the work had ended. The message now arrives, also for work that ends while the Session is being loaded, and an Agent API caller that waits for the final answer waits for it.

When the Session's model was deleted and the switch to another one is refused, the Session keeps its background work and the report. Both were lost before.
