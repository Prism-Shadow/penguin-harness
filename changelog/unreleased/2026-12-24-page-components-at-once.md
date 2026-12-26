# An Agent knows the components before it writes an app's page

- **Date:** 2026-12-24
- **Type:** feat
- **Scope:** `agent-development`, `ui`

[中文版](2026-12-24-page-components-at-once.zh.md)

The `penguin-plugin` Skill now carries a list of the components an app's page is made of, with their props, the icons' names and the `--ui-*` variables. It is on disk as soon as the plugin is installed on an Agent. Until now the props reached the disk only after a page had been loaded for the first time, so the Agent searched for them elsewhere before its first line.

The Skill's check no longer gives up after 30 seconds while the server is still loading an app. It says "Still loading" every 15 seconds and waits up to 5 minutes for each answer.
