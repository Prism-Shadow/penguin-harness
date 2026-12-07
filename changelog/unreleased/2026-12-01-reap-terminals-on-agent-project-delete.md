# Deleting an Agent or Project now closes its Sessions' Dock terminals

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2007](https://github.com/Prism-Shadow/penguin-harness/pull/2007)

[中文版](2026-12-01-reap-terminals-on-agent-project-delete.zh.md)

Deleting an Agent (including when removing an organization with `deleteAgents=1`) or deleting a Project dropped the Session rows from the database without closing live Dock PTY terminals attached to those Sessions, leaving orphaned shell processes alive in `GET /api/terminals`.

## Details

- Added `disposeBySession(sessionId)` to `TerminalManager` / `Terminals` to immediately tear down and unregister all terminals bound to a removed Session.
- `removeOne` (Agent deletion) and `ProjectService.destroyProject` (Project deletion) now collect the affected Session ids before dropping their rows and dispose any live Dock terminals bound to them while leaving free terminals and other Projects' terminals untouched.
