# 控制台 Source 健康检查与写请求上限

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

[English](2026-12-03-rsi-console-health-limits.md)

Source health 对 pull 源同时探测 `/v1/info` 与 `skills.pull`，返回激活 Skill 摘要；声明 pull 但没有 endpoint 的源返回不可用；push 源返回最近会话的同步状态。控制台 JSON 写端点限制为 2 MiB；Benchmark 导入对非字符串 content 与非 `utf8`/`base64` encoding 返回 `400 invalid_request`。
