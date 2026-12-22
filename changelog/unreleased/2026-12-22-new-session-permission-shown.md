# A new Session is never looser than the permission button showed

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `web`

[中文版](2026-12-22-new-session-permission-shown.zh.md)

A home page left open sent the approval mode it had read, even after someone set a stricter one for the Project. The request now names a permission only when the person picked one on the page, and the server applies the Project's current one otherwise.

## Details

- The defaults are read again when a message goes out. If they are looser by then, the Session starts with what the button showed when the message was sent. This covers the approval mode, file access and network.
- On a machine, the request names the Project's current approval mode, because the machine's copy can be older.
- The button reads the defaults again when the person comes back to the page.
