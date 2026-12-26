# The Trace panel no longer cuts its date

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `trace`

[中文版](2026-12-22-trace-date-whole.zh.md)

In a narrow Trace panel the date could shrink to “1…”. What does not fit is now left out whole: the file size first, and the date only when the panel is at its narrowest with extra-large text. Resting the pointer on the line shows all of it.
