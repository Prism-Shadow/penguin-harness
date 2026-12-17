# 向后兼容

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `server`, `library/project`
- **PR:** [#2238](https://github.com/Prism-Shadow/penguin-harness/pull/2238), [#2005](https://github.com/Prism-Shadow/penguin-harness/pull/2005)

[English](2026-12-17-backward-compatibility.md)

面向 0.3.0 保留的限时 0.2.x 向后兼容桥接项。按机器选择插件偏好（传入 `loadPluginHost` 的 `machine_id`）在确认替代方案前永久保留。

## 旧版服务器锁探测与辅助函数

`packages/server/src/lock.ts`（`@prismshadow/penguin-server/lock`）将 `<root>/server.owner` 上的单实例操作系统文件锁与供 CLI 和桌面端使用的 `<root>/server.lock` 发现元数据区分开来。取得 `<root>/server.owner` 后，`acquireRootOwner()` 仍执行 0.3.0 之前的回环探测（`liveServerLock`），尽力检测未持有系统锁的旧版运行中服务器。`acquireServerLock()` 与 `releaseServerLock()` 以 `COMPAT(0.3.0)` 保持导出，且仍为活跃内部调用点所用（`owner.publish()` 与 `owner.release()` 依赖它们写入和清理 `<root>/server.lock`），因此发现文件与这两个辅助函数均不能直接删除。待旧版服务器与依赖调用方完成升级后，服务端维护者（`packages/server`）于 0.3.0 评审移除旧回环探测并退场 `COMPAT(0.3.0)` 导出。

## Scope 之前 0.2.x 的 `projects` 表回填

`library/project/src/repos/projects.ts` 中的 `ProjectsRepo.setup()`（`COMPAT(0.3.0)`）在启动时为 Scope 之前的 `projects` 记录回填缺失的 Scope 绑定。若 `/projects` 曾被分离（即使之后重建），启动会跳过回填；否则仅绑定在 `/projects` 下无存活条目也无墓碑的记录，忽略其他父节点下的同名墓碑，不复活已删除项目。用户无需操作。到 0.3.0 时，待受支持的 0.2.x 安装均运行过含绑定的版本且不再支持跳过中间版本直接升级后，L1 与 Scope 维护者（`packages/server`、`library/project`、`library/scope`）仅删除旧回填循环及守卫，永久保留 `/projects` 注册与创建/删除时的实时绑定（单向 `ScopeNodes.unlink`）。
