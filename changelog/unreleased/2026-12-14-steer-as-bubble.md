# Web App: a delivered steering message is the person's ordinary bubble; a queued one waits in a tray on the composer

- **Date:** 2026-12-14
- **Type:** change
- **Scope:** `web`, `ui`, `session`
- **PR:** [#2244](https://github.com/Prism-Shadow/penguin-harness/pull/2244)

[中文版](2026-12-14-steer-as-bubble.zh.md)

A message sent while a Task runs (Steer, the default mid-run send mode) used to show as a smaller bordered chip with a person glyph and a **User steering** label, and, until the agent took it in, as a "Steering queued — delivered with the next turn: …" line above the composer. Now:

- **Delivered:** drawn with the same component as any message the person sends — the same accent-tinted bubble, at the point where the agent received it, with its images and files above it, the same hover footer (time and Copy), links, and a Skills banner for a `[use_skills]` block. It still starts no Task: no outline entry, and the Task's stats row still comes once, at its end. Like a prompt, it stands apart from the reply around it, so pointing at it no longer lights the reply's stats row.
- **Queued (not delivered yet):** a row in a quiet tray docked on the composer's top edge, one line each: "Queued" as plain text, the message cut to one line, the count of its images and files, and Interrupt, Recall and Copy, always in view. When the agent takes it in, the row leaves and the bubble appears in the conversation in the same update, without an entrance animation. A reload shows the same.
- The subagent panel keeps its "Steering queued" line, since it has no undelivered-steering mirror to list. Queued follow-ups keep their lines.

The UI package adds `QueuedTray`, `QueuedRow` and `QueuedRowAction`; `MessageBubble` drops its `steering` variant and `MessageRow` its `spacing` prop, and `MessageRow` gains `animate`.
