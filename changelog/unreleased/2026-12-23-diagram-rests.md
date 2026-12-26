# A diagram no longer flickers, and leaves the text under it in place

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-23-diagram-rests.zh.md)

A diagram a little wider than its column could switch between two sizes without end. It now settles at once. When you scroll up to a diagram, it is drawn before it comes on screen, and if it is drawn while its upper part is off screen, the text under it stays where it is.
