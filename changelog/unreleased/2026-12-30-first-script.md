# The app opens sooner

- **Date:** 2026-12-30
- **Type:** perf
- **Scope:** `web`, `server`

[中文版](2026-12-30-first-script.zh.md)

The app loads less when it opens. The charts of Usage and of a company's Finance now come when you open these pages. A chart's room is kept, so nothing moves when it arrives.

When a chart can't be loaded, its own place says so and offers the reload, and the rest of the page stays usable. The server now answers a file under `/assets/` that it doesn't have with 404, no longer with the app's page.
