# Deleting a Session, Agent, or Project now closes its Dock terminals

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2007](https://github.com/Prism-Shadow/penguin-harness/pull/2007)

[中文版](2026-12-01-reap-terminals-on-agent-project-delete.zh.md)

Deleting a Session (directly or through archive batch deletion, including subagent children), an Agent (including when removing an organization with `deleteAgents=1`), or a Project dropped the Session rows from the database without closing live Dock PTY terminals attached to those Sessions, leaving orphaned shell processes alive in `GET /api/terminals`.

## Details

- Added `disposeBySession(sessionId)` to `TerminalManager` / `Terminals` to immediately tear down and unregister all terminals bound to a removed Session, draining queued final output before notifying attached viewers once with the observed `Exit` frame.
- Wired `disposeBySession` into `deleteSessionTree` (direct Session deletion and archive batch deletion), `removeOne` (Agent deletion), and `ProjectService.destroyProject` (Project deletion), and re-validated Session existence after `resolveCwd` so a concurrent terminal open cannot spawn an orphan PTY for a deleted Session.
