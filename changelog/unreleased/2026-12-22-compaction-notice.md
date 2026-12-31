# No compaction notice for a threshold you never set

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2340](https://github.com/Prism-Shadow/penguin-harness/pull/2340)

[中文版](2026-12-22-compaction-notice.zh.md)

The notice above the message box about the compaction threshold appeared in every conversation on a model with a context window below 256,000 tokens. It now appears only when you set a threshold yourself and the model can't hold it. Its button changes the setting to what fits in one click. The setting holds in all the Agent's conversations: a message says so, with the old value, and offers Undo for ten seconds. Changing the threshold in the context panel does the same.
