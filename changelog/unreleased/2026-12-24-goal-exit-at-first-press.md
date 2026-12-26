# A goal's x works at the first press while the budget field is open

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/session`

[中文版](2026-12-24-goal-exit-at-first-press.zh.md)

With a goal's token budget field open, a press on the x that exits goal mode could do nothing. The press saved the budget first, the new text was wider or narrower, and the x moved away before the mouse button was released. Now the text beside the x changes only once the button is up. The x of a skill or a quotation after the goal had the same fault.
