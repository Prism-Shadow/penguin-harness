# Agents suggest installing a sandbox before unattended evaluations or cleanup

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `library/sandbox`, `library/platform`, `docs`
- **PR:** [#2363](https://github.com/Prism-Shadow/penguin-harness/pull/2363)

[中文版](2026-12-22-sandbox-setup-advice.zh.md)

When no sandbox backend is available, the server asks agents to warn you before unattended evaluations or recursive cleanup. Subagents pass the warning to their caller. If the sandbox blocks a command, the error tells the agent whether to wait for a check, suggest installation, or ask for help with a failed or unsuitable backend. The warning leaves the Session’s permissions unchanged.
