# Esc leaves an app in full screen, and the round exit button keeps out of its way

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `library/workbench`, `web`

[中文版](2026-12-29-app-full-page-exit.zh.md)

The exit button of an app in full screen stood in the bottom right corner, over the app's own settings and send button. It now rests low on the left edge, and you can still drag it along either edge. Esc leaves full screen too, and both take you to the app's window with the app at the same place.

## Details

- The button can no longer be tucked away, because it is the way out.
- Esc closes an open menu or dialog first, and stays with a text field that has words in it.
- An app that takes a few seconds says that it is being prepared, which happens on its first opening.
