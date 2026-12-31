# Existing Agents are offered the prompt for tasks on days of the week

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `core`

[中文版](2026-12-25-schedules-default-offered.zh.md)

The default scheduled-tasks prompt had learned to describe `days`, which keeps a daily task to days of the week, but only newly created Agents got it. The kernel version moved to `2026-12-25` (the `schedules` tab), so Agents created earlier now show "New default configuration", and "Update" brings them the new prompt. An Agent whose scheduled-tasks prompt was changed keeps its own.
