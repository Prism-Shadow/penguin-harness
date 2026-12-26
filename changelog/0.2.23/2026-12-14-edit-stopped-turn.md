# Web App: Edit beside Retry on a stopped turn

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `web`, `library/session`, `ui-gallery`
- **PR:** [#2201](https://github.com/Prism-Shadow/penguin-harness/pull/2201)

[中文版](2026-12-14-edit-stopped-turn.zh.md)

When the conversation ends on a turn the user stopped, its 「[Aborted]」 line now offers **Edit** after **Retry**, in the same bracketed text style. Edit puts the message that opened the stopped run back in the composer: its text (staged references already rode it as text), its images and attached files, and the Skills it was sent with, those the Agent still has. The user changes it and sends it again.

- The message merges into the composer the way a recalled queued message does: in front of anything already typed, attachments ahead of the staged ones. Nothing typed is lost and nothing is asked.
- The stopped turn stays in the conversation and its input stays held, as with Retry; the edited message goes out as a new message.
- Edit appears where Retry does (the conversation's last line, nothing running, the main conversation), and only when the run began with a message the user sent: not after a hook's continue, a goal round, a schedule, an organization trigger, a background notice or a hand-off, not on the turn cap's 「[Stopped]」 line, and not when a Task completed after the message.
- Images and files are read back from the Session's Trace and scratchpad; one that can no longer be read is left out. Edit spins while they load and stays disabled once the message is in the composer.
- The ui-gallery's retry board shows Edit on its stop marker.
