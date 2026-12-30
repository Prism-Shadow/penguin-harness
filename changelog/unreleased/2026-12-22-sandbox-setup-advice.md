# Sandbox errors explain how to resolve a blocked command

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `library/sandbox`, `docs`
- **PR:** [#2363](https://github.com/Prism-Shadow/penguin-harness/pull/2363)

[中文版](2026-12-22-sandbox-setup-advice.zh.md)

The sandbox still blocks commands when it cannot enforce the Session’s policy. The error now explains whether to wait for checks to finish, install a backend for this machine, fix a failed check, or choose a backend that supports all the selected restrictions.
