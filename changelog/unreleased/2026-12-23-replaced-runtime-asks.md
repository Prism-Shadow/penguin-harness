# A background subagent's question can be answered after a change of the model settings

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2426](https://github.com/Prism-Shadow/penguin-harness/pull/2426)

[中文版](2026-12-23-replaced-runtime-asks.zh.md)

A Session is loaded again with its next message after the Project's model settings were saved, while its background subagents go on working. If one of them then needed an approval, the Session did not know the question: no answer reached the subagent, and it waited until somebody stopped it. The question now counts as the Session's, and the answer arrives. An open question also no longer holds back the change: the next message already runs with the new settings.
