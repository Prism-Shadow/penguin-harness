# The Shortcuts ball slides off buttons on a phone

- **Date:** 2027-01-02
- **Type:** fix
- **Scope:** `web`, `session`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2027-01-02-launcher-clear-of-controls.zh.md)

On a phone the Shortcuts ball floats over the conversation and could come to rest on a button, a field or a terminal. Once the page is still, it now slides to the nearest free height.

## Details

- It moves only when it covers something, after scrolling has stopped or the conversation has changed height, and not while a finger is down, the user types or drags it. With no free height it stays.
- The place the user chose stays as it was. A ball the user puts on a button by hand stays there until the page moves.
- A button that runs across most of the page does not count: it can be pressed beside the ball.
- Wider windows, where the conversation keeps room for the ball, are unchanged.
