# The first ↩ on screen no longer holds up the search

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `kit`

[中文版](2026-12-23-return-key-glyph.zh.md)

On macOS, the system had to look for a font with the ↩ of a shortcut the first time one was drawn, just as the search opened. The kit now takes the return sign of the system's own font, which is loaded anyway.
