# A background subagent's question can be answered after a change of the model settings

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2426](https://github.com/Prism-Shadow/penguin-harness/pull/2426)

[中文版](2026-12-23-replaced-runtime-asks.zh.md)

After the Project's model settings are saved, a Session is loaded again with its next message, while its background subagents go on working. If one of them then needed an approval, no answer reached it, and it waited until somebody stopped it. The answer now arrives. An open question also no longer holds the change back: the next message already runs with the new settings.
