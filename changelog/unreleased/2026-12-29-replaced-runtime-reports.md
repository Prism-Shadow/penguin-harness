# Background work keeps its report when a Session is loaded anew

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `platform`

[中文版](2026-12-29-replaced-runtime-reports.zh.md)

A change of a Project's model settings loads its Sessions anew, while background work of theirs goes on. When that work ended while the Session was busy, its report could be lost. The Agent now always gets it.

## Details

- When a switch away from a deleted model is refused, the Session's background work stays its own, and still reports.
- A one-shot run waits for such a report as well before it gives its answer.
