# A Session hears how work it sent to another Session's subagent ended

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `core`, `platform`, `docs`

[中文版](2026-12-29-other-sessions-subagent.zh.md)

An Agent can send a prompt to a subagent of another Session. When that round outlived the call, nothing told the sender how it ended. The sender now gets the same report as for a subagent of its own, with the answer.

## Details

- A round that somebody else stops is reported as stopped. One the sender stopped itself is not reported.
- When a tool call of that subagent waits for a person, `input_subagent` returns at once and names the Session to answer in. Before, the caller waited in silence for up to five minutes.
- A one-shot run such as `penguin run` does not wait for such a round, since that subagent may in turn wait for it.
