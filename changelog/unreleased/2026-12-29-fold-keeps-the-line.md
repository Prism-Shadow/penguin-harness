# Folding the sidebar no longer loses the line you are reading

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `session`, `web`

[中文版](2026-12-29-fold-keeps-the-line.zh.md)

In a narrower window the text of a conversation wraps anew when the sidebar folds or unfolds. If you had scrolled up only a little from the end, the conversation then took you for somebody at the end: the text jumped as the slide ended, and new messages pulled the view down. Further up, the text could jump by a line or two as the slide began. The text now glides to its place, and after unfolding you are back on the line you were reading. If you go to the end after a change of width, new messages keep coming into view as before.
