# A message sent right after New chat opens is no longer held without a word

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `library/session`, `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518)

[中文版](2026-12-25-new-chat-send-never-silent.zh.md)

Send or Enter in New chat did nothing while the Project's Agents or models were still loading. The message now waits, the box says what it waits for, and it goes out as soon as they are there. If they can't be read, the words stay in the box and the page says so with a Retry button; if no default model is among them, it says that too.
