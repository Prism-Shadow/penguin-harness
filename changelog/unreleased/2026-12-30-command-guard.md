# Command Guard asks before risky recursive deletions

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `plugins/command-guard`, `core`, `library/platform`
- **PR:** [#2363](https://github.com/Prism-Shadow/penguin-harness/pull/2363)

[中文版](2026-12-30-command-guard.zh.md)

PenguinHarness preinstalled Command Guard for all Agents, including subagents. It asks for approval before a recursive deletion can clear the workspace, reach outside it or expand an unresolved path such as `"$dir"/*`. The check runs even under allow-all and requires no sandbox.

See [Backward compatibility](2026-12-30-backward-compatibility.md) for existing Projects.
