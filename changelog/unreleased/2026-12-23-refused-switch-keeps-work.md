# A refused model switch keeps the Session's background work

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`

[中文版](2026-12-23-refused-switch-keeps-work.zh.md)

When the model of a Session was deleted, the Session can be switched to another one. If that switch was refused, for example because the new model did not answer, the background commands and subagents that still ran in the Session went on out of reach: the Session no longer listed them, nobody could stop them, and their report was lost. The Session now keeps them, and the report arrives.
