# Benchmark case 详情返回初始工作区

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-server`

[English](2026-12-03-rsi-case-workspace.md)

`GET /console/v1/benchmarks/:id/cases/:caseId` 现在返回该 case 的初始工作区文件，包含 UTF-8 或 base64 内容与字节数。单文件上限 256 KiB、单 case 上限 2 MiB；超限文件只返回元数据、`truncated: true` 且无 encoding。本次不包含运行后的工作区文件 diff。
