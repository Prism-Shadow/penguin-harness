# A recording sent to a running Agent arrives

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2451](https://github.com/Prism-Shadow/penguin-harness/pull/2451)

[中文版](2026-12-24-steer-with-audio.zh.md)

A recording sent on its own while the Agent works now reaches it with the next turn. It used to come back to the message box when the run ended, or was lost if a text followed it. Like in any other message, the clip is saved to the Session scratchpad and named in the message, and a model without audio input gets the file's path.
