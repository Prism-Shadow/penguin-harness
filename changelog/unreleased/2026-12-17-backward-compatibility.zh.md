# 向后兼容

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `server`, `library/db`, `library/project`, `library/workbench`, `core`, `amsp`
- **PR:** [#2238](https://github.com/Prism-Shadow/penguin-harness/pull/2238), [#2005](https://github.com/Prism-Shadow/penguin-harness/pull/2005), [#2241](https://github.com/Prism-Shadow/penguin-harness/pull/2241), [#2243](https://github.com/Prism-Shadow/penguin-harness/pull/2243), [#2506](https://github.com/Prism-Shadow/penguin-harness/pull/2506)

[English](2026-12-17-backward-compatibility.md)

面向 0.3.0 保留的限时 0.2.x 向后兼容桥接项。按机器选择插件偏好（传入 `loadPluginHost` 的 `machine_id`）在确认替代方案前永久保留。

## 旧版服务器锁探测与辅助函数

`packages/server/src/lock.ts`（`@prismshadow/penguin-server/lock`）将 `<root>/server.owner` 上的单实例操作系统文件锁与供 CLI 和桌面端使用的 `<root>/server.lock` 发现元数据区分开来。取得 `<root>/server.owner` 后，`acquireRootOwner()` 仍执行 0.3.0 之前的回环探测（`liveServerLock`），尽力检测未持有系统锁的旧版运行中服务器。`acquireServerLock()` 与 `releaseServerLock()` 以 `COMPAT(0.3.0)` 保持导出，且仍为活跃内部调用点所用（`owner.publish()` 与 `owner.release()` 依赖它们写入和清理 `<root>/server.lock`），因此发现文件与这两个辅助函数均不能直接删除。待旧版服务器与依赖调用方完成升级后，服务端维护者（`packages/server`）于 0.3.0 评审移除旧回环探测并退场 `COMPAT(0.3.0)` 导出。

## Scope 之前 0.2.x 的 `projects` 表回填

`library/project/src/repos/projects.ts` 中的 `ProjectsRepo.setup()`（`COMPAT(0.3.0)`）在启动时为 Scope 之前的 `projects` 记录回填缺失的 Scope 绑定。若 `/projects` 曾被分离（即使之后重建），启动会跳过回填；否则仅绑定在 `/projects` 下无存活条目也无墓碑的记录，忽略其他父节点下的同名墓碑，不复活已删除项目。用户无需操作。到 0.3.0 时，待受支持的 0.2.x 安装均运行过含绑定的版本且不再支持跳过中间版本直接升级后，L1 与 Scope 维护者（`packages/server`、`library/project`、`library/scope`）仅删除旧回填循环及守卫，永久保留 `/projects` 注册与创建/删除时的实时绑定（单向 `ScopeNodes.unlink`）。

## 旧版 `WorkbenchHost` 与 `WorkbenchMain` 接口键

`library/workbench/src/workbench-compat.ts` 仅在内存中为清单与缓存的 `.harness/` 接口表将 `@prismshadow/penguin-server#WorkbenchHost` 与 `@prismshadow/penguin-server#WorkbenchMain` 映射至 `penguin#WorkbenchHost` 与 `penguin#WorkbenchMain`，由 `library/workbench/src/service.ts` 中的两处调用触发。不改写磁盘上的已安装文件，也不提供通用别名；其他仍使用 `@prismshadow/penguin-server#...` 键的清单须重新构建。待 `@penguinharness/rsi-workbench@0.2.1` 被新版本取代且受支持的既有 Workbench 完成迁移后，Workbench 维护者（`library/workbench`）于 0.3.0 删除该同级文件及 `service.ts` 中的两处调用。

## 已弃用的 `formatPageId` 导出

活跃页面已改用 PRFC-0029 `ScopeIds` ID（`page-YYYY-MM-DD-<14-char Base58>`）且不再回退，但 `packages/core/src/internal/session-support.ts` 中的 `formatPageId()`（经 `packages/core/src/index.ts` 重导出）仍以 `@deprecated`（`COMPAT(0.3.0)`）保留导出。外部调用方应在 0.3.0 前停止导入。L1 与 Scope / Workbench 维护者（`packages/core`、`library/workbench`、`library/scope`）于 0.3.0 单独评审而非自动删除，须先确认已无调用方并通过破坏性 API 评审。

## 历史 Trace 中的旧版 `PageSource` 读取

`packages/amsp/src/records/page-id.ts` 中的 `isPageSource()`（`COMPAT(0.3.0)`）继续接受 PRFC-0029 与旧版 `page-YYYY-MM-DD-HH-mm-ss-<8 hex>` 来源，使历史 Trace 无需改写文件即可继续读取；用户无需操作。该读取逻辑在 0.3.0 不自动删除：L1 与 Scope / Workbench 维护者（`packages/amsp`、`packages/core`、`library/scope`）须在 0.3.0 另行策略评审后再决定是否可选收窄，确保保留的历史 Trace 不被静默误判。

## 0.3.0 之前的 SQLite 升级与废弃表清理桥

`packages/server/src/hmr/compat.ts`（`COMPAT(0.3.0)`）集中收口了无法纳入声明式 `DbModule.schemas` 仅扩展 DDL 的 0.2.x 数据库兼容桥，由 `packages/server/src/hmr/platform.ts` 中的两处调用触发：`runPreBootDbCompat()` 在 `DbModule.setup()` 应用领域与插件 schema 之前为 0.2.2 旧库一次性补齐并从 `usage_records`（否则 `created_at`）回填 `sessions.last_active_at`，确保插件对 `sessions(last_active_at)` 建索引在首次打开旧库时即可成功；`runPostBootDbCompat()` 通过只前进 `schema_migrations` 账本执行剩余两条废弃表清理（热切换时延迟执行的 `2026-09-02-drop-goal-state`，以及清理 `org_chat_state` / `org_chat_reads` 的 `2026-09-16-company-mode-channels`）。用户无需操作。到 0.3.0 不再支持直接从 0.2.x 数据库升级时，数据库与服务端维护者（`packages/server`、`library/db`）直接删除 `packages/server/src/hmr/compat.ts`、`packages/server/test/db/db-compat.test.ts` 以及 `packages/server/src/hmr/platform.ts` 中的两处调用即可（无需改动 `library/db` 任何公开 API）。
