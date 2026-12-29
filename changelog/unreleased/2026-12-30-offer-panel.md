# A plugin can offer a panel without moving the window

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `web-plugin`, `web`

[中文版](2026-12-30-offer-panel.zh.md)

A plugin's web half has `offerPanel` beside `openPanel`, for a panel that nobody asked for, such as the browser when an Agent starts to use it. It has the same arguments. Where the window has no room for the panel, the button of its side says that it is there, and nothing moves.

`openPanel` does the same when it is called without a press of the person: within a second of one, in the conversation it was made in, counts as asked for. Typing in a text field does not.
