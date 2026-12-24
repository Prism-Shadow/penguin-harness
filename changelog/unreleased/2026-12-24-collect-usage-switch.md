# Task Manager turns CPU and memory collection on and off

- **Date:** 2026-12-24
- **Type:** feature
- **Scope:** `plugins/task-manager`

[中文版](2026-12-24-collect-usage-switch.zh.md)

Task Manager offered to turn on the collection of CPU and memory, but turning it off meant going to Settings. A switch on the page now does both.

## Details

- The switch is an administrator's and applies to everyone on the server. While collection is off, a member reads who can turn it on.
- If the server refuses the change, the switch goes back and the reason is shown.
