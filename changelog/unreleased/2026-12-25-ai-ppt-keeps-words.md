# AI PPT loses no words

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `plugins/use-bento-slides`

[中文版](2026-12-25-ai-ppt-keeps-words.zh.md)

What you write in a presentation is saved while you write, and two windows on one presentation keep in step.

## Details

- Words in a text box are saved about a second after you pause. Before, they were saved only when you left the box, so a reload or a change of page lost them. While somebody else changes the same presentation, they are saved after a pause of a few seconds.
- Two windows with the same presentation open hear of each other's changes. Where both changed the same text, one stays and the other version is in **History**.
- Changes made without a connection are saved as soon as it is back.
