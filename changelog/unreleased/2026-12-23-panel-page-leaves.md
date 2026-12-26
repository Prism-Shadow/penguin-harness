# A page that leaves a conversation's panel fades out where it stood

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-23-panel-page-leaves.zh.md)

Opening an app from App Center in a conversation's panel, choosing another tab there or putting the panel away made the page that left jump to the full width of the window. It then faded over the conversation for about a fifth of a second. It now keeps its place and its size until it is gone, in the right and the bottom panel, and also while the window is being resized.
