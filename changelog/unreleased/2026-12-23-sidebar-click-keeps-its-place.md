# A folder you close stays under the pointer

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `session`

[中文版](2026-12-23-sidebar-click-keeps-its-place.zh.md)

Click a folder in a scrolled sidebar and it stays where you clicked it, so a second click opens it again. Before, the list could slide away under the pointer, and the second click closed another folder.

## Details

- The same goes for "Show less" at the end of a long folder. It used to leave you several folders further down.
- Close the last folder and the list keeps its place for the second click. It comes down once the pointer has left, so the space under it does not stay empty.
- When "Show less" leaves too few chats to hold the button in place, the list glides up in one movement. It used to jump.
- When a chat rises past what you see, or comes in above it, nothing on screen moves. Rows used to slide up and back.
- This works the same in the browser and in the Mac app.
