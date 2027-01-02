# Feishu bots work at an API domain with a port

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `messaging`
- **PR:** [#2581](https://github.com/Prism-Shadow/penguin-harness/pull/2581)

[中文版](2026-12-28-feishu-api-domain-port.zh.md)

Made every call of a Feishu bot reach an API domain that has a port, such as `https://feishu.example.com:8443`. Before, such a bot connected and received messages, while testing the connection, reading pictures and files, and sending any reply failed with `request miss 8443 path argument`.
