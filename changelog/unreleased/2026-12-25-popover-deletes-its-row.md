# After deleting a row from its popover, the keyboard stays in the list

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-25-popover-deletes-its-row.zh.md)

When a button in a popover deletes the row that the popover was opened from, the keyboard focus now goes to the list, as it does after a dialog. Before, nothing had the focus.
