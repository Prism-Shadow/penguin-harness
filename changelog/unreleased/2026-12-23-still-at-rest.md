# A long conversation stands still while you read

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-23-still-at-rest.zh.md)

In a conversation of more than twenty rows, the text could tremble while nobody touched it. At some scroll places the page added and removed the messages just above the screen without end, which kept a processor core busy. The page now rests at every place.

## Details

- Messages that leave the page keep exactly the room they had, the space between them included, at every text size and in every theme. The text on screen stays on the same pixels when messages above it go or come back, or a picture above it arrives.
- A message is taken off the page further from the screen than it is added, and only after you have scrolled.
- When something you fold makes room on the screen, the messages below come in at once. Before, that place stayed empty until the next scroll.
