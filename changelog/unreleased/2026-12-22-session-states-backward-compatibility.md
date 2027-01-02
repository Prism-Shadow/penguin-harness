# Backward compatibility: machines without background chats

- **Date:** 2026-12-27
- **Type:** feat
- **Scope:** `web`, `library/session`
- **PR:** [#2562](https://github.com/Prism-Shadow/penguin-harness/pull/2562)

[Chinese](2026-12-22-session-states-backward-compatibility.zh.md)

A connected machine on a version before this one knows two lists of conversations, not three.

- **Its Sessions.** They carry no `category`, and `archived: true` for a person's archived conversation and a program's alike. The Web App (`packages/web/src/lib/session-grouping.ts`, `sessionCategory`) reads such a Session as archived or active, as before.
- **Its lists.** It ignores `list=background` and answers with its archive. The server (`library/session/src/archived-sessions-service.ts`) leaves that answer out of **Background chats**, so the machine's background conversations stay under **Archived chats**.
- **What it runs.** The machine applies its own rules: a conversation archived there can still run until the machine is updated.

Updating the machine is the only step for the user. Both places are marked `compat(1.0)`; the maintainers of `packages/web` and `library/session` remove them at 1.0.
