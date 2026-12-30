# A long conversation costs less to scroll and to resize

- **Date:** 2026-12-25
- **Type:** perf
- **Scope:** `session`, `web`

[中文版](2026-12-25-scroll-a-long-conversation.zh.md)

Scrolling through a long conversation takes less work in every frame. While you drag the edge of the sidebar or of a panel beside it, only the text in view and close to it is wrapped anew.

## Details

- The rest keeps the height it had and is back as soon as the edge is let go, or once the width has rested. The text in view stays where it is.
- Selecting, copying, finding and printing during a drag still reach the whole conversation.
- While the width changes, and for up to a second after it, a screen reader doesn't reach the text far from the view.
