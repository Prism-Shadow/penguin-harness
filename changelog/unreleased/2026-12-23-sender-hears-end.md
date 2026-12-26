# A Session hears how the work it sent to another Session's subagent ended

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `session`, `docs`

[中文版](2026-12-23-sender-hears-end.zh.md)

A Session can send a prompt to a subagent of another Session with `input_subagent`. If that subagent then waited for an approval, or took longer than the call, the sender was told that it was still running and never heard more. It now gets the same `[background_task_done]` message as for its own subagents, once, with the subagent's last answer.

## Details

- The message says `stopped` when a person stopped the subagent or deleted its Session, and `failed` with the cause when it failed. A round that the sender stopped itself is not reported to it.
- Two cases bring no message: the prompt joined a round already under way, or the server restarted before the round ended. The sender then reads the result with `input_subagent`.
- The Session that the subagent belongs to is told nothing, as before: it did not ask for the work.
- A sender that waits for such a message stays loaded until it has it.
- The report of any background work also arrives when the Project's models were changed while the work ran. Before, it was lost.
