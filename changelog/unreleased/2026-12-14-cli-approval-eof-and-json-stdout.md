# CLI: prevent approval prompt hang after stdin EOF and keep `--json` stdout clean

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `cli`, `session`
- **PR:** [#2220](https://github.com/Prism-Shadow/penguin-harness/pull/2220)

[中文版](2026-12-14-cli-approval-eof-and-json-stdout.zh.md)

Fixed two defects in CLI tool-call approval handling during headless and `--json` runs. `promptApproval` in `library/session/src/cli/approval.ts` now returns `"deny"` immediately when its input stream is already closed or at EOF, and resolves `"deny"` if the stream closes mid-prompt instead of hanging on a second `approval_request` when stdin cannot emit `end` again. `penguin run --json` and `penguin session input -m ... --json` now route approval prompts to `process.stderr` so `process.stdout` remains valid JSON even when a command-policy or manual approval request fires.
