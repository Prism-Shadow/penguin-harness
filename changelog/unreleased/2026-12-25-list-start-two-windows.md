# Lists made by Agents keep changes from two windows

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `plugins`

[中文版](2026-12-25-list-start-two-windows.zh.md)

When a list app made by an Agent was open in two windows, saving an entry in one could undo what the other had just changed in it. Now each window changes only what was edited there. An entry that was deleted in the other window comes back if you save it.
