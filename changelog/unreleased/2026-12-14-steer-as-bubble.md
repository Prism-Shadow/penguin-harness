# Web App: a steering message is the person's ordinary message bubble

- **Date:** 2026-12-14
- **Type:** change
- **Scope:** `web`, `ui`, `session`
- **PR:** [#2244](https://github.com/Prism-Shadow/penguin-harness/pull/2244)

[中文版](2026-12-14-steer-as-bubble.zh.md)

A message sent while a Task runs (Steer, the default mid-run send mode) used to show as a smaller bordered chip with a person glyph and a **User steering** label, and, until the agent took it in, as a "Steering queued — delivered with the next turn: …" line above the composer. It is now drawn with the same component as any message the person sends:

- **Delivered:** the same accent-tinted bubble, at the point where the agent received it, with its images and files above it as a prompt's, the same hover footer (time and Copy), links, and a Skills banner for a `[use_skills]` block. It still starts no Task: no outline entry, and the Task's stats row still comes once, at its end. Like a prompt, it stands apart from the reply around it, so pointing at it no longer lights the reply's stats row.
- **Not delivered yet:** the same bubble at the end of the conversation, where it will land, with a plain "Pending" line in its footer (plus the count of its images and files) that stays in view. Interrupt, Recall and Copy show on hover, where a delivered message shows its time. When the agent takes it in, the delivered copy replaces it in place in one update, without an entrance animation, so the bubble does not move or blink. A reload shows the same.
- The composer no longer lists steering messages above it; queued follow-ups and an interrupt waiting to go out keep their lines. The subagent panel keeps its "Steering queued" line, since it has no undelivered-steering mirror to draw from.

The UI package's `MessageBubble` drops its `steering` variant and `MessageRow` its `spacing` prop; `MessageRow` gains `animate`, and `MessageMeta` gains `status` and `actions`.
