# Automatic compaction threshold

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `agent`, `session`, `web`, `docs`
- **PR:** [#2031](https://github.com/Prism-Shadow/penguin-harness/pull/2031), [#2001](https://github.com/Prism-Shadow/penguin-harness/pull/2001)
- **Issue:** [#1999](https://github.com/Prism-Shadow/penguin-harness/issues/1999)

[中文版](2026-12-02-model-compaction-threshold.zh.md)

New Agents no longer store a compaction threshold, so the settings stop showing `256000` as if the owner had chosen it. No Session's trigger point moved: a missing value already read as 256,000, capped by the model's window.

## Details

- Stopped writing `compaction.max_context_length` into a new or reset Agent's `system_config.yaml`. **Update kernel** removes the old default from a Runtime tab that still equals the built-in one. An edited tab keeps its number, and so does an Agent created with a thinking level other than `medium`, as some default models set it: it compacts where it did, and clearing the field makes it automatic.
- The Agent's Runtime tab takes an empty context threshold and shows it as **Automatic**.
- The composer's context panel says **Automatic threshold**, or offers **Use automatic** when the Agent has a number of its own.
- The notice that the model's window is smaller than the threshold appears only for a threshold the owner set.
- `PUT /api/projects/:projectId/agents/:agentId/config` accepts `compaction.maxContextLength: null`, which removes the stored value and keeps the file's comments.
- In a conversation on a connected machine, the composer reads and changes the threshold of the Agent on that machine, not of the one with the same id on this server.
