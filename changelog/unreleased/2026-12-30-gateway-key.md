# A gateway connected by its key works in a Project that never had it

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `library/project`, `server`

[中文版](2026-12-30-gateway-key.zh.md)

A Project that has neither the models nor the settings of a gateway, such as OpenRouter or TokenDance, can now be connected by typing its key. Before, the page said that it was connected, but every model you then added said "No key" and couldn't run, because the key was stored without the address it is for.

A Project that already looks like this is repaired once, the next time the server starts. No model changes the address it runs on.
