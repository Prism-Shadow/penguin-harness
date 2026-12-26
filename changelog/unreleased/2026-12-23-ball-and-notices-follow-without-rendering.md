# The panels button and the notices follow the message box with less work

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `kit`, `web`

[中文版](2026-12-23-ball-and-notices-follow-without-rendering.zh.md)

The round panels button and the notices in the corner make room for the message box, the sidebar and the side panel with less work in every frame.

## Details

- `FloatingBall` renders only when its area gets too narrow for it or wide enough again. It had rendered, with its menu button and its tooltip, for every pixel its area gained or lost.
- The download window and the notices above it write their place straight to the page. Each step had rendered them and set up their watchers anew.
- In a scripted scroll through a long conversation, these two made at least 50 of 71 renders, as the message box folds and unfolds on the way.
