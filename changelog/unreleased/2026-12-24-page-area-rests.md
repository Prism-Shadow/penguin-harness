# A page whose address stands is not rendered with the page area

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `web`

[中文版](2026-12-24-page-area-rests.zh.md)

Each time the page area had something of its own to do, such as letting go of the conversation that was left, it rendered every page in it again in one frame, those behind the shown one included. A page is now rendered again only when its own address or its own data changes.
