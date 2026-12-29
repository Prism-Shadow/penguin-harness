# A recording sent to a running Agent arrives

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2451](https://github.com/Prism-Shadow/penguin-harness/pull/2451)

[中文版](2026-12-24-steer-with-audio.zh.md)

- A recording sent on its own while the Agent works now reaches it with the next turn. It used to wait until the run ended and then came back to the message box; if a text was sent after it, the recording was lost and the text came back although it had been delivered.
- A clip sent this way is saved to the Session scratchpad and named in the message, as in any other message. The Trace no longer holds its bytes, and a model without audio input gets the file's path instead of the clip.
