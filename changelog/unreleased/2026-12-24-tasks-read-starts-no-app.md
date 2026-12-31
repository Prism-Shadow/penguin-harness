# The Tasks page no longer starts every app to show its list

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `plugins/task-manager`, `library/workbench`, `library/agent`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2467](https://github.com/Prism-Shadow/penguin-harness/pull/2467), [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519)

[中文版](2026-12-24-tasks-read-starts-no-app.zh.md)

Opening the Tasks page for the first time after a start took several seconds, and nothing else got an answer meanwhile: the server compiled and started every app of every Agent, only to learn their names. The page now opens at once, also while the server is busy with other pages.

## Details

- The list takes the apps the server already knows, from memory. An app that hasn't been opened since the server started has no Session to show there, so nothing is missing from the list.
- It also asks for the Agents' names only. Before, each read went through the plugins, the Vault, the memory and the schedules of every Agent, and through all source files of every app, every 2.5 seconds while a Session was running.
- For plugin authors: `Workbenches.known` answers an Agent's apps with their page ids without loading any, and `AgentLifecycle.agentNames` answers a Project's Agents by name.
