# 向后兼容

- **Date:** 2026-12-17
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2238](https://github.com/Prism-Shadow/penguin-harness/pull/2238)

[English](2026-12-17-backward-compatibility.md)

面向 0.3.0 保留的限时 0.2.x 向后兼容桥接项。

## 旧版服务器锁探测与辅助函数

`packages/server/src/lock.ts`（`@prismshadow/penguin-server/lock`）将 `<root>/server.owner` 上的单实例操作系统文件锁与供 CLI 和桌面端使用的 `<root>/server.lock` 发现元数据区分开来。取得 `<root>/server.owner` 后，`acquireRootOwner()` 仍执行 0.3.0 之前的回环探测（`liveServerLock`），尽力检测未持有系统锁的旧版运行中服务器。`acquireServerLock()` 与 `releaseServerLock()` 以 `COMPAT(0.3.0)` 保持导出，且仍为活跃内部调用点所用（`owner.publish()` 与 `owner.release()` 依赖它们写入和清理 `<root>/server.lock`），因此发现文件与这两个辅助函数均不能直接删除。待旧版服务器与依赖调用方完成升级后，服务端维护者（`packages/server`）于 0.3.0 评审移除旧回环探测并退场 `COMPAT(0.3.0)` 导出。
