# A time typed right after the picker opens stays

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#2581](https://github.com/Prism-Shadow/penguin-harness/pull/2581)

[中文版](2026-12-28-time-wheel-typed-value.zh.md)

Kept an hour or a minute typed on the wheels of the time and date-and-time pickers within the first moment after they open. Before, the wheel could turn back to the time it had opened on, and a scheduled task was saved with that time. Typing the hour or minute the wheel already held, such as 13 at 13:05, no longer ends on its first digit.
