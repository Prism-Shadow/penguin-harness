# Changes of page start at once, and what arrives or counts moves instead of jumping

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `web`, `kit`, `library/session`, `library/workspace`

[中文版](2026-12-22-app-motion.zh.md)

Opening another page never shows an empty window or two pages through each other: the new page is there in the frame that takes the old one away. An app docked beside a conversation leaves from its own place, and sending the first message of a new chat keeps the message box where it is.

## Details

- Switching from one conversation to another has no fade: the new one is there in one frame, at its final place. One whose messages take longer than a moment to load shows its title and message box right away, ready to type in, and the messages come in above it.
- Tabs and dock panels change at once under reduced motion; a change to another kind of page keeps a short fade.
- A finished reply no longer blurs in again each time its conversation is opened, and a reply still arriving does not start its reveal over.
- During a run the conversation's tokens and cost count to each new value, and steps added to an open work group fade in.
- In App Center, tiles glide to their new places after a drop or a move into a folder. A model group or a machine that is added or removed enters and leaves as a row.
