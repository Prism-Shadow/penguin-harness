# 实验总览 ETag 跟随返回体

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

`GET /console/v1/experiments/:expId` 现在根据返回的总览现场计算 ETag，运行进入 queued/running/completed 时会使客户端的 `If-None-Match` 失效，不再返回过期的 `304`。响应体中的 `etag` 与 `ETag` 头始终一致。
