# Backward compatibility

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `plugins/command-guard`, `library/plugin`, `library/project`, `server`
- **PR:** [#2363](https://github.com/Prism-Shadow/penguin-harness/pull/2363)

[中文版](2026-12-30-backward-compatibility.zh.md)

On the first startup after upgrade, the server preinstalls Project Security Policy for existing Projects. If a Project has no `command_policy` block or the block contains only the unchanged factory rule list, the server enables the policy with just the deletion dry run on. No action is required.

Explicit switches, custom rules and empty rule lists stay as configured. The server retries failed writes on the next startup. Once it records a Project as complete, later edits survive restarts. An administrator’s decision to stop the plugin also persists.

The maintainer preparing 1.0 will remove this policy migration and the shared one-time preinstall mechanism.
