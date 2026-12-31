# 每个库都能识别来自另一个库副本的拒绝

- **Date:** 2026-12-30
- **Type:** refactor
- **Scope:** `agent`, `machine`, `model`, `organization`, `platform`, `plugin`, `terminal`, `trace`, `workbench`

[English](2026-12-30-errors-by-brand.md)

每个库在构建时都带有自己的一份 `HttpError`。现在各个库都像服务器一样用 `isHttpError(err)` 判断，拒绝从一个库传到另一个库时，会保留自己的错误码和说明。
