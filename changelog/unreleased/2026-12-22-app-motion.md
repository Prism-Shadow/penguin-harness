# Changes of page start at once

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `web`, `library/workspace`

[中文版](2026-12-22-app-motion.zh.md)

Opening another page never shows an empty window or two pages through each other: the new page is there in the frame that takes the old one away. An app docked beside a conversation leaves from its own place, and sending the first message of a new chat keeps the message box where it is.

## Details

- Switching from one conversation to another has no fade: the new one is there in one frame, at its final place. One whose messages have to be loaded shows its title and message box right away, ready to type in, and the messages come in above it.
- Tabs and dock panels change at once under reduced motion; a change to another kind of page keeps a short fade.
