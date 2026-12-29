# What you type while a terminal's connection is down is kept

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `library/terminal`

[中文版](2026-12-29-terminal-typing-kept.zh.md)

What you typed into a terminal while its connection was down was lost. It is now kept and sent once the connection is back, each key once. After a second without a connection, the panel's bar says so.
