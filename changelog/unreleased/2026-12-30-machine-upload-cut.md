# An upload to another machine that stops halfway no longer disturbs the server

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `library/machine`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[中文版](2026-12-30-machine-upload-cut.zh.md)

When a file is uploaded to a connected machine and the upload stops halfway, the server now ends the transfer to that machine and goes on working. The machine is not reported as unreachable for it.
