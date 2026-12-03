# RSI console session reports server feature switches

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-console-features.zh.md)

Added a `features` object to `GET /console/v1/session`, alongside the token identity, project/agent binding, scopes, and proof public keys. It reports the experiment stages the running L3 server can execute, derived from the injected experiment drivers, so the workbench can hide entry points the server cannot serve.
