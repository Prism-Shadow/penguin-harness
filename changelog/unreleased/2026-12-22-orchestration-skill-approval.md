# The orchestration skill and the docs describe today's approval defaults

- **Date:** 2026-12-22
- **Type:** docs
- **Scope:** `agent-development`, `docs`, `cli`

[中文版](2026-12-22-orchestration-skill-approval.zh.md)

The `penguin-orchestration` skill said that a new Session starts on `allow-all` when there is no calling Session, that a failed lookup of the caller does the same, and that an unattended `always-ask` Session hangs. It now describes the Project's approval mode, the stricter reading after a failed lookup, and the commands that stop instead of waiting.

## Details

- The skill no longer advises passing `--approve allow-all`. It tells the Agent to ask the user before it passes a looser mode than its own.
- The tools page of the docs and the CLI's README name the Project's default approval mode instead of `allow-all`.
