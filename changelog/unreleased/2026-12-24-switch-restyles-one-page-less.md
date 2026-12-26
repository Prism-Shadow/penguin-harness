# Changing the page no longer styles both pages again

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `web`

[中文版](2026-12-24-switch-restyles-one-page-less.zh.md)

One rule for the message box after a first message followed the mark that tells which page is on screen. The browser therefore styled half of a conversation again whenever that mark changed: 235 elements for the page that comes and as many for the one that leaves, now 9. Nothing looks different.
