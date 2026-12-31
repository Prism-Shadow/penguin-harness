# A Session taken from its Trace starts on its Project's approval mode

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `session`, `trace`, `organization`, `server`

[中文版](2026-12-29-adopted-session-approval.zh.md)

At startup the server adopts every Session that has a Trace but no row in its database, for example after a data folder was copied. Such a Session, and one made from an imported Trace, now takes the mode a new Session of its Project starts with: the Project's `[default_chat].approval_mode`, then the default sandbox preset's mode while the sandbox is on, then `allow-all`.

## Details

- It also holds for the conversations that come with an Agent archive or a restored backup.
- When the Project's config cannot be read, the Session asks before every tool call.
- An organization's Session asks when it is adopted, and takes the organization's own mode as soon as company mode names it as a desk or a ticket's Session. A person's own conversation attached to a ticket keeps its mode.
- Sessions adopted or imported by an earlier version keep the mode they have.
