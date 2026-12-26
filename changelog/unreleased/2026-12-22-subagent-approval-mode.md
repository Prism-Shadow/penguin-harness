# A subagent's Session runs on the approval mode of the Session that spawned it

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `server`, `docs`

[中文版](2026-12-22-subagent-approval-mode.zh.md)

A subagent's Session was stored as `allow-all`, whatever its parent was on. Its tool calls asked on the parent while the parent ran it, but a `penguin run` inside it, a Task sent to it directly and a copy of it ran every tool call without asking. It now runs on its parent's approval mode, and a later change on the parent reaches it.

## Details

- The rule goes up the whole chain: a subagent's subagent follows both Sessions above it.
- A stricter mode set on the subagent's Session itself stands, also while its parent runs it. A looser one than its parent's is refused with `409` `approval_follows_parent`.
- Subagents of organization Sessions, scheduled tasks, workbench Sessions and Agent API Sessions follow those Sessions, so on `allow-all` they run as before.
- When another Session sends such a subagent a Task and a call of it waits for a person, `input_subagent` returns at once and names the Session to answer in. The question is asked on the subagent's own Session, which no list shows, and the caller waited in silence for up to five minutes.
- Subagent Sessions from earlier versions follow their parent too. See [Backward compatibility](2026-12-22-backward-compatibility.md).
