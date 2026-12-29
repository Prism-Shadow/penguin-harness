# A picture that loads above no longer takes you back to the end of a conversation

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `library/session`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[中文版](2026-12-29-reading-place.zh.md)

If you had scrolled up a little in a conversation and a picture above finished loading, the view took that for your way back and followed the newest text again. The same happened when the conversation got shorter. It now stays where you read, until you scroll down to the end yourself.
