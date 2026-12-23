# Long conversations keep up with a dragged edge

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `web`, `session`, `ui`

[中文版](2026-12-23-long-conversations-while-dragging.zh.md)

Dragging the edge of the sidebar or of a panel beside a long conversation costs less in every frame: only the text in view and close to it is wrapped anew while the width changes.

## Details

- The rest keeps the height it had and is back as soon as the edge is let go, or once the width has rested. The text in view stays where it is.
- Selecting, copying, finding and printing during a drag still reach the whole conversation.
- While the width changes, and for about half a second after it, a screen reader doesn't reach the text far from the view.
- The same now holds for a long file in the Files panel: its text is back sooner after the edge is let go.
