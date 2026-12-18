# Concurrent plugin downloads

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `library/plugin`, `server`
- **PR:** [#2309](https://github.com/Prism-Shadow/penguin-harness/pull/2309)

[中文版](2026-12-18-concurrent-plugin-installs.zh.md)

The server began downloading plugin releases in parallel. On machines without npm, registry downloads can also overlap. Cancelling a download or a queued install leaves other installs running.

The server serialized changes to the shared plugin library, each Project’s deployment tables and each Agent’s installed plugins. Installing two plugins on one Agent now keeps both sets of MCP servers.
