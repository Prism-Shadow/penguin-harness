# An imported Trace takes its Project's approval mode

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `trace`, `server`

[中文版](2026-12-23-imported-session-approval.zh.md)

A Session made from an imported Trace file always started on `allow-all`, also in a Project whose new chats ask. It now starts on the mode a new Session of that Project would start with, like [a Session adopted from its Trace](2026-12-22-adopted-session-approval.md). The same holds for the conversations that come with an Agent archive or a restored backup.

## Details

- When the Project's config cannot be read, the imported Session asks before every tool call.
- A subagent's Session follows the Session that spawned it.
- Sessions imported by an earlier version keep the mode they have.
