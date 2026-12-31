# 归档前的统计会说明有多少对话正在工作

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `workspace`, `session`, `server`, `docs`

[English](2026-12-29-archive-count-at-work.md)

`GET /api/projects/:projectId/sessions/archive?workspaceGroup=` 现在还会说明所统计的对话中有多少正在运行（`running`）、多少在等待审批（`waiting`）。归档不会停止它们，客户端可以在询问之前说明这一点。
