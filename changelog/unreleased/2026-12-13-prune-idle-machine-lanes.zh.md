# 清理空闲的机器传输队列

- Date: 2026-12-13
- Type: fix
- Scope: `library/machine`
- PR: [#2181](https://github.com/Prism-Shadow/penguin-harness/pull/2181)
- Issue: [#2061](https://github.com/Prism-Shadow/penguin-harness/issues/2061)

[English](2026-12-13-prune-idle-machine-lanes.md)

机器传输层会在某个地址的最后一项操作结束后清理对应的队列条目，操作失败时也会清理。

## 队列顺序

较早的操作结束时会保留较新的队列条目。同一地址的操作仍按顺序执行，不同地址的操作可以独立推进。
