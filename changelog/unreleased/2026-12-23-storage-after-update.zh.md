# 热更新后，存储页面能继续统计磁盘用量

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `storage`
- **PR:** [#2444](https://github.com/Prism-Shadow/penguin-harness/pull/2444)

[English](2026-12-23-storage-after-update.md)

热更新后，「设置 → 存储」能打开，却可能一直不显示磁盘用量。现在停止上一轮统计不会取消下一轮，无需重启服务器就能刷新用量。
