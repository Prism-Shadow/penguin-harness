# 隐藏应用后立即重新显示，应用不再保持隐藏

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `workbench`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2501](https://github.com/Prism-Shadow/penguin-harness/pull/2501), [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519)

[English](2026-12-25-app-switches-in-order.md)

磁盘较慢时，紧接着对同一个 Agent 的工作台做两次改动，写入的先后可能颠倒：隐藏应用后马上重新显示，应用却仍然隐藏。现在按操作的先后写入。在应用中心和侧边栏里显示或隐藏、启用或停用工作台、恢复到某个版本以及删除，都是如此。
