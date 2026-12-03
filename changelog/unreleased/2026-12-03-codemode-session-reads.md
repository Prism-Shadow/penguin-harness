# Read and review file changes in CodeMode

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `core`, `server`, `amsp`, `web`, `cli`

[中文版](2026-12-03-codemode-session-reads.zh.md)

Added an opt-in CodeMode tool for reading files within an Agent Session. Each read uses the Session’s tool policy. The conversation receives the script’s result, while the Trace records the start and end of the execution.

When a script prepares file changes, the Web App shows one approval with the paths and the complete diff. Approving applies the batch. If any target changed since the preview, prepare a new plan.

An Agent can also submit a script from its active foreground tool call with `penguin codemode --file <path>` or `penguin codemode -` for standard input.
