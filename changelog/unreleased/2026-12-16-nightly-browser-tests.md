# Nightly browser tests for Session and Workspace flows

- **Date:** 2026-12-16
- **Type:** process
- **Scope:** `web`, `ci`
- **PR:** [#2282](https://github.com/Prism-Shadow/penguin-harness/pull/2282)
- **Issue:** [#2145](https://github.com/Prism-Shadow/penguin-harness/issues/2145)

[中文版](2026-12-16-nightly-browser-tests.zh.md)

Updated the browser tests for the App Center, Workspace menus, Session docks and download panel. The file preview tests configured a default model before creating a Session.

## Streaming and retries

Simulated a silent API socket and checked that the Session resumed from the last event it received. The mock model kept streaming while the browser measured scrolling. The retry tests checked that HTTP 403 ended the run, HTTP 429 offered a retry and correcting credentials after HTTP 401 preserved the original message.
