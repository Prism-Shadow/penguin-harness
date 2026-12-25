# No compaction notice for a threshold you never set

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2340](https://github.com/Prism-Shadow/penguin-harness/pull/2340)

[中文版](2026-12-22-compaction-notice.zh.md)

Every conversation on a model with a context window below 256,000 tokens, such as a 200k model, carried a notice above the message box that asked to lower the compaction threshold, on an Agent nobody had changed. The notice now appears only when you set a threshold yourself and the model can't hold it.

## Details

- The notice says in plain words what compaction does, at what size you set it to start and at what size it starts with this model.
- Its button changes the setting to that size in one click, in place of opening the Agent settings. The setting holds in all the Agent's conversations: a message says so, with the old value, and offers Undo for ten seconds. Changing the threshold in the context panel does the same.
- Agents created before 0.2.4, with a threshold of 128,000, show no notice on smaller models either.
