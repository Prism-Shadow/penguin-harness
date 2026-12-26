# The last steps of a conversation open more evenly

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `session`, `web`

[中文版](2026-12-24-steps-drawn-evenly.zh.md)

Opening a long run of steps at the end of a conversation no longer draws many steps in one frame as the view speeds up. The heaviest frame is about a fifth shorter.

## Details

- The animation, the finished list and the place the view ends at are unchanged.
- When you scroll back while it opens, the steps you come to are drawn as before.
