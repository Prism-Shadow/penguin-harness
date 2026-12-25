# `/agent` and `/model` wait for their lists

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `library/session`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2393](https://github.com/Prism-Shadow/penguin-harness/pull/2393)

[中文版](2026-12-23-command-before-its-list.zh.md)

Fixed `/agent` and `/model` being sent to the model as a message, or picking a Skill with a similar name, when you pressed Enter right after a conversation opened. The command now waits and opens its list as soon as the list has loaded. If loading fails, the command's row says so, and choosing it tries again.
