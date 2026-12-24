# The Task Manager Skill has a new version, and Kit Checks asks for one

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `plugins/task-manager`, `ci`

[中文版](2026-12-25-plugin-versions-on-our-line.zh.md)

The Task Manager Skill's text changed under its old version, so an Agent that has it installed was not told about an update. It now has a new one.

Kit Checks compares the changed plugins with main and fails when a version is missing. Until now only a pull request to main did this.
