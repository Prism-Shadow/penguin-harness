# A conversation comes on screen with less work

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `web`, `kit`

[中文版](2026-12-23-switch-one-render.zh.md)

The frame that brings a conversation on screen rendered part of the window twice, because its run groups, file cards and the area for dropped files each asked for another render. They now ask only when something has changed. The Terminal panel also stays in the lists of panels from one conversation to the next, instead of leaving them for a moment.
