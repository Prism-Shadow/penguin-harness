# An Agent that couldn't be read can be asked for again

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/agent`

[中文版](2026-12-24-agent-read-again.zh.md)

When the server couldn't read an Agent, its page showed the error and nothing to press. It now has a **Retry** button, which keeps its place and the keyboard's focus while it asks again.
