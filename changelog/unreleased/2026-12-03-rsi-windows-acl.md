# Secret files use an explicit current-user ACL on Windows

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-windows-acl.zh.md)

Signing keys, `master.key`, and `admin-token` are now written with an explicit current-user-only ACL on Windows (`icacls /inheritance:r`); POSIX keeps mode `0600`. Loading an existing secret file fails closed when its Windows ACL still inherits permissions or its POSIX mode is readable by group or others.
