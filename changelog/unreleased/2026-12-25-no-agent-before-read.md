# Dialogs no longer say "no Agent" while the list is still loading

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`, `agent`, `plugin`, `setting`

[中文](2026-12-25-no-agent-before-read.zh.md)

The "Create with AI" dialogs of the Agents page, the App Center, the model library, schedules and environment variables said that the Project has no Agent until the list had loaded, and kept saying so when it could not be loaded. They now leave the line empty while the list loads, and show what went wrong with a Retry button when loading fails.

In the plugin market, a plugin's details said that no Agent has it before the Agents had answered. They now wait for the answer. "Fix with AI" and "Configure with AI" wait for the list too, instead of reporting that there is no Agent to do the work.
