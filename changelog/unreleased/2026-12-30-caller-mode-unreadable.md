# A Session started by an Agent asks when its caller's approval mode can't be read

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `cli`, `server`

[中文版](2026-12-30-caller-mode-unreadable.zh.md)

When an Agent runs `penguin run` or `penguin chat`, the new Session takes over the approval mode of the Session that Agent works in. If the server could not answer for that Session just then, the new one got the Project's default mode. It now asks before every tool call (`always-ask`), and the warning says so.

`--approve` still sets the mode you want. When the server does not know the calling Session, because it was deleted or belongs to another server, the Project's default applies as before.
