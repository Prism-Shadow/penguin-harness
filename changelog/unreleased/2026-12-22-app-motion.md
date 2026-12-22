# Changes of page start at once, and what arrives or counts moves instead of jumping

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `web`, `kit`, `library/session`, `library/workspace`

[中文版](2026-12-22-app-motion.zh.md)

Opening another page starts on the frame after the click: the new page fades in while the old one is gone within a few frames, so two pages are no longer read through each other. An app docked beside a conversation leaves from its own place, and sending the first message of a new chat keeps the message box where it is.

## Details

- Switching from one conversation to another replaces the old one at once, with the app docked beside it.
- Tabs and dock panels change at once under reduced motion; a change of page keeps a short fade.
- A finished reply no longer blurs in again each time its conversation is opened, and a reply still arriving does not start its reveal over.
- During a run the conversation's tokens and cost count to each new value, and steps added to an open work group fade in.
- In App Center, tiles glide to their new places after a drop or a move into a folder. A model group or a machine that is added or removed enters and leaves as a row.
