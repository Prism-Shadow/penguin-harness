# A Session adopted from its Trace takes its Project's approval mode

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `server`

[中文版](2026-12-22-adopted-session-approval.zh.md)

At startup the server adopts every Session that has a Trace but no row in its database, for example after a data folder was copied or the database was lost. An adopted Session always started on `allow-all`. It now takes the mode a new Session of its Project would start with: the Project's `[default_chat].approval_mode`, then the default sandbox preset's mode while the sandbox is on, then `allow-all`.

## Details

- An organization's Session asks when it is adopted, and takes the organization's own approval mode as soon as company mode names it as a desk or a ticket's Session. A Trace does not record that mode: an organization on `deny-all` used to get its desks back on `allow-all`. A person's own conversation attached to a ticket keeps its mode.
- A subagent's Session follows the Session that spawned it.
- When the Project's config cannot be read, the adopted Session asks before every tool call.
- Sessions adopted by an earlier version keep the mode they have.
