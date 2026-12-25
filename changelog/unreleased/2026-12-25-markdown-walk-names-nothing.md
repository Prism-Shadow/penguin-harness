# Markdown is drawn with less work

- **Date:** 2026-12-25
- **Type:** perf
- **Scope:** `web`

[中文版](2026-12-25-markdown-walk-names-nothing.zh.md)

The package that walks a Markdown text gave the function of every node a name of its own, which only a stack trace shows. That was most of the walk, and every text in the app goes through it. The build now leaves the names out. In the frames of a scrollbar pulled through a long reply drawn in part, scripts take about 5 ms instead of 7.6. Nothing looks different.
