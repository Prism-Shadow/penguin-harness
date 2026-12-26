# Enter sends your first message, however soon you press it

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`

[中文版](2026-12-23-first-enter-sends.zh.md)

On a start page that had just opened, an Enter pressed at the very moment the models arrived did nothing: the text stayed in the box, unsent. The message now waits until the default model is chosen and then goes out by itself.
