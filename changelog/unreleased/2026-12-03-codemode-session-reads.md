# Read several files in one CodeMode call

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `core`, `server`, `amsp`

[中文版](2026-12-03-codemode-session-reads.zh.md)

Added an opt-in CodeMode tool for reading files within an Agent Session. Each read uses the Session’s tool policy. The conversation receives the script’s result, while the Trace records the start and end of the execution.
