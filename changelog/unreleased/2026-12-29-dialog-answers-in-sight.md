# A dialog's answer is seen where the button was pressed

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-29-dialog-answers-in-sight.zh.md)

A dialog now says why it couldn't save, or what a test found, right above its buttons. In a long dialog the answer used to stand at the end of the scrolled part, out of sight, so a press on Save or Test connection seemed to do nothing.

## Details

- This holds for the dialogs of MCP servers, new Agents, scheduled tasks, new organizations, hiring and editing an employee, adding a model provider, adding a machine, new App Center groups and importing browser data.
- A screen reader announces the answer.
