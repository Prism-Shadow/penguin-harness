# A folder you close stays under the pointer

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `session`

[中文版](2026-12-23-sidebar-click-keeps-its-place.zh.md)

Click a folder in a scrolled sidebar and it stays where you clicked it, so a second click opens it again. Before, the list could slide away under the pointer, and the second click closed another folder.

## Details

- The same goes for "Show less" at the end of a long folder. It used to leave you several folders further down.
- When a chat rises past what you see, or comes in above it, nothing on screen moves. Rows used to slide up and back.
- This works the same in the browser and in the Mac app.
