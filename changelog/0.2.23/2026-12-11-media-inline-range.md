# Workspace files: video and audio stream inline by byte range

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `workspace`, `server`
- **PR:** [#2186](https://github.com/Prism-Shadow/penguin-harness/pull/2186)

[中文版](2026-12-11-media-inline-range.zh.md)

The file content endpoint now streams video and audio files inline, without `download=1`, through the same path a download takes. The file is read from an open handle with no size cap, and the response carries its real media type, `Content-Length` and `Accept-Ranges: bytes`. A single `Range` is answered with `206`, so the preview's player can seek in a long recording, including on a machine reached through the proxy. Other inline reads are unchanged: they are read whole, capped at 50 MB, and do not honour ranges.
