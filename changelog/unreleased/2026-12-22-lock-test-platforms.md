# The server lock test runs on macOS and Windows

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `server`
- **PR:** [#2384](https://github.com/Prism-Shadow/penguin-harness/pull/2384)

[中文版](2026-12-22-lock-test-platforms.zh.md)

The test that allows one server per data root uses `::1` as its second loopback address on macOS, and on Windows no longer expects a stopped server to run its shutdown.
