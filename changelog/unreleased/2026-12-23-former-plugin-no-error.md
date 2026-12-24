# The Git plugin of earlier versions no longer shows as an error after an update

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `library/plugin`

[中文版](2026-12-23-former-plugin-no-error.zh.md)

Earlier versions listed `agent-state-git` in every Project. It is no longer part of PenguinHarness, so after an update the Plugins page said that it is not installed on this machine, and nobody could mend that. It is now left out of the page and the log. The Project keeps the entry, so an earlier version that opens the same data finds the plugin again.
