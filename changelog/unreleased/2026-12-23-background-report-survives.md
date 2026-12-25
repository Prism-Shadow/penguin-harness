# The report of background work survives a change of the model settings

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2419](https://github.com/Prism-Shadow/penguin-harness/pull/2419)

[中文版](2026-12-23-background-report-survives.zh.md)

A Session is loaded again with its next message after the Project's model settings were saved. If a background command or subagent of that Session ended after this, its `[background_task_done]` message was lost, and the model never heard how the work had ended. The message now arrives.

## Details

- The replaced runtime stays until its report has been handed over, and is released at the next idle sweep after that.
- Work that ends while the Session is being loaded again is reported too.
- An Agent API caller that waits for the final answer waits for such a report too.
- When the Session's model was deleted and the switch to another model is refused, the Session keeps the runtime it had, with its work and the report. Before, both were lost with the refused switch.
