# Keep Agent workbench routes with the Workbench service

- **Date:** 2026-12-31
- **Type:** refactor
- **Scope:** `library/workbench`, `packages/server`

[中文版](2026-12-31-workbench-module.zh.md)

The full Server now selects one Workbench module for the Agent runtime, App Center routes and RSI migration. Onboarding still opens a directory without loading the Agent runtime.
