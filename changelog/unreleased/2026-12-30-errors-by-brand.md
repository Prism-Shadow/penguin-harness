# Every library knows a refusal from another library's copy

- **Date:** 2026-12-30
- **Type:** refactor
- **Scope:** `agent`, `machine`, `model`, `organization`, `platform`, `plugin`, `terminal`, `trace`, `workbench`

[中文版](2026-12-30-errors-by-brand.zh.md)

Each library is built with its own copy of `HttpError`. The libraries now ask `isHttpError(err)`, as the server does, so a refusal keeps its code and message when it passes from one library to another.
