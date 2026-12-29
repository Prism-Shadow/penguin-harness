# A subagent's Session runs no looser than the Session that spawned it

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `session`, `trace`, `platform`, `server`, `docs`

[中文版](2026-12-29-subagent-approval-mode.zh.md)

A subagent's Session now runs on the approval mode of the Session that spawned it, however it is reached: through its parent, by a Task sent to it directly, or by a `penguin run` inside it. A later change on the parent reaches it.

## Details

- The rule goes up the whole chain: a subagent's subagent follows both Sessions above it.
- A stricter mode set on the subagent's Session itself stands, also while its parent runs it. A looser one than its parent's is refused with `409` `approval_follows_parent`.
- Subagent Sessions from earlier versions follow their parent too. The parent is looked up in the Traces when such a Session is first opened. If none is found, the Session asks before every tool call until you set its mode.
