# The figures above a conversation keep their place while a reply is written

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`

[中文版](2026-12-23-bar-figures-keep-their-place.zh.md)

When a run started or ended, the token count above the conversation moved sideways, and in long conversations it moved again whenever the elapsed time gained or lost a digit of its seconds. The figures now take the same room during a run as after it.
