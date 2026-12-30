# Project security policies include a deletion dry run

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `plugins/command-guard`, `core`, `library/platform`
- **PR:** [#2363](https://github.com/Prism-Shadow/penguin-harness/pull/2363)

[中文版](2026-12-30-command-guard.zh.md)

PenguinHarness preinstalled the Project Security Policy plugin and made it available in the plugin market. New Projects started with the policy on and only the deletion dry run enabled. Agents and subagents now ask before a recursive deletion could reach outside the workspace, even without a sandbox.

See [Backward compatibility](2026-12-30-backward-compatibility.md) for existing Projects.
