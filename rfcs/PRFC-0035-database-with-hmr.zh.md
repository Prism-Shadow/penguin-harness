# PRFC-0035 Database with HMR

[English](PRFC-0035-database-with-hmr.md)

- Feature Name: `database-with-hmr`
- Start Date: 2026-12-25
- Category: Harness / Runtime
- Related: [PRFC-0001](./PRFC-0001-module.md), [PRFC-0002](./PRFC-0002-hmr.md), [PRFC-0003](./PRFC-0003-plugin.md), [PRFC-0007](./PRFC-0007-schema-migrations.md)

## Summary
[summary]: #summary

本 RFC 定义了单一宿主 SQLite 数据库在[热模块替换（HMR）](./PRFC-0002-hmr.zh.md#guide-level-explanation)与[模块化插件](./PRFC-0003-plugin.zh.md#guide-level-explanation)体系下的协作模型。宿主运行时跨平台热切换独占连接生命周期；零选项的数据库模块收集各业务域模块与插件贡献的类型化、仅扩展（expand-only）schema 语句，在可组合的 savepoint 中按确定性安全顺序执行，之后再向下游仓库发布收窄后的查询能力。

## Motivation
[motivation]: #motivation

[PRFC-0007](./PRFC-0007-schema-migrations.zh.md#motivation) 确立了热推送平台运行在存活数据库之上、启动失败即回滚到旧版本的前提，从而要求热路径只做增量（`swapSafe`）演进。随着服务端按 [PRFC-0001](./PRFC-0001-module.zh.md#guide-level-explanation) 与 [PRFC-0003](./PRFC-0003-plugin.zh.md#guide-level-explanation) 拆分为独立领域库与可热插拔插件，出现了三组结构性冲突：

1. **集中式巨型 schema 与领域自治的冲突**：把所有表塞在底层数据库包的单一 schema 文件里，迫使 L1 基础包感知所有上层业务表，也无法让外部插件与内置领域用同一机制声明自己的表。
2. **非类型化原始 SQL 字符串与跨模块顺序的冲突**：在插件 slot 上直接接收原始 SQL 字符串，要么导致跨模块执行顺序脆弱（插件在另一模块的 `ALTER TABLE` 执行前就对新列建索引），要么诱使宿主写脆弱的运行时 SQL 正则解析器来分类和拦截 DDL。
3. **启动期循环依赖与选项膨胀**：为了在启动模块树之前查库决定加载哪些插件，不得不给数据库模块叠前置 schema 跳过集合、阶段钩子和插件归属映射，破坏了 L1 边界，还导致冷启动重复执行 schema。

与此同时，各仓库和迁移步骤直接写顶层 `BEGIN` / `COMMIT` / `ROLLBACK` 无法在嵌套事务中组合；短生命周期的外部 CLI 进程访问运行中服务的数据库文件时，也不得在活跃 prepared statement 之下改写 schema。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

HMR 下的数据库由四条清晰边界构成：

### 1. 单一宿主连接与收窄的查询能力

宿主进程只打开一次 SQLite 单写者连接（开启 WAL、busy timeout 与外键约束），并在整个进程生命期与每一次 HMR 热切换中持有它。每次启动新的平台世代时，数据库模块以**零选项**接收该连接句柄，执行所有贡献的 schema，然后只发布语句准备与执行能力，绝不暴露关闭连接的方法。

外部短生命周期工具（如状态探针或签发 token 的 CLI 命令）绝不复用服务端的迁移打开路径，而是使用专用的非迁移连接模式：只读模式（在驱动层拒绝建文件与任何写入）或仅打开已存在模式（配置外键与 busy timeout，不做任何 DDL）。

### 2. 通过类型化 SQL 标记实现去中心化 schema 归属

数据库模块本身不拥有任何业务表。每个领域库和插件都在自己的模块中把表声明为 schema 贡献，挂载到数据库模块的 schema slot 上。

贡献者不必受限于自定义 ORM DSL，也无需靠宿主正则猜 SQL，而是用轻量类型化标记类包装标准 SQLite SQL：

- **`SqlStatement`** — 所有 SQL DDL 语句的具体基类，可直接作为非类型化逃生舱使用（如视图、触发器或其他合法 SQLite DDL），不把扩展能力堵在门外。
- **`CreateTable`** — 幂等的 `CREATE TABLE IF NOT EXISTS ...`。
- **`AddColumn`** — 单条 `ALTER TABLE ... ADD COLUMN ...` 语句，遇到重复列错误视为幂等跳过。新增列必须可空或带默认值，确保 HMR 回滚后旧版本仍能正常写入。
- **`CreateIndex`** — 幂等的 `CREATE INDEX IF NOT EXISTS ...`。
- **`DropIndex`** — 幂等的 `DROP INDEX IF EXISTS ...`，仅用于清理被替代的派生索引（绝不删数据）。
- **`ExpandStep`** — 具名、同步、一次性的扩展数据变换或回填步骤，记录在共享的具名迁移账本中。

全程零运行时 SQL 正则解析：标记类型本身即声明了执行阶段。

### 3. 跨独立模块的确定性分阶段执行

由于领域模块与插件相互独立注册，插件可能对另一模块通过 `AddColumn` 新增的列建索引，或者创建跨表视图。数据库模块在发布查询能力之前收集整棵树的所有 schema 贡献，并按固定安全顺序执行：

1. 所有声明式语句在单个 savepoint 内原子执行，分为五个阶段：
   `CreateTable` -> `AddColumn` -> `CreateIndex` -> `DropIndex` -> 其他 `SqlStatement`。
2. 所有 `ExpandStep` 通过共享具名迁移账本按声明顺序各执行一次；执行任何语句前先拒绝重复的步骤名。

### 4. 基于 savepoint 的可组合嵌套事务

仓库、schema 执行器与迁移运行器中的所有多语句写入统一使用唯一命名的 SQLite `SAVEPOINT` 帧，而非顶层 `BEGIN` / `COMMIT` / `ROLLBACK`。任意操作都可以安全嵌套在其他事务内，失败时仅回滚自身帧，不破坏外层事务，也不吞掉原始异常。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 连接生命周期与访问模式

数据库层按进程所有权划分四种同步连接模式：

| 模式 | 文件创建 | PRAGMA 配置 | Schema / 迁移 | 目标调用方 |
| --- | --- | --- | --- | --- |
| 裸打开（Bare） | 创建父目录与文件 | WAL、`busy_timeout`、`foreign_keys` | 无 | 模块树启动前的宿主运行时 |
| 迁移打开（Migrating） | 创建父目录与文件 | WAL、`busy_timeout`、`foreign_keys` | 应用调用方显式传入的 schemas | 独立工具与隔离的领域单测 |
| 仅打开已存在（Existing-only） | 拒绝缺失文件 | `busy_timeout`、`foreign_keys` | 无 | 访问存活服务的短生命周期外部写者（CLI） |
| 只读（Read-only） | 拒绝缺失文件与写入 | `busy_timeout`、驱动 `readOnly` | 无 | 外部状态探针与只读检查器 |

跨 HMR 热切换时（[PRFC-0002](./PRFC-0002-hmr.zh.md#reference-level-explanation)），宿主运行时在其资源注册表中保持该单一裸连接打开。每个新平台世代都在同一句柄上实例化新的数据库模块；由于下游消费者拿不到 `close()`，旧模块树销毁不会关闭供新世代使用的连接。

### 零选项数据库模块与启动顺序

数据库模块只接受宿主连接句柄——不接收跳过列表、不接收内置阶段回调、不接收插件阶段分区，也不接收插件错误归属映射。

为了让这一设计成立且不再需要启动前补跑部分 schema，插件加载清单必须在数据库之外决定（例如通过根目录的插件锁文件与项目配置文件）；任何依赖数据库的对账逻辑一律在模块树（及数据库模块与各领域仓库）就绪之后再执行。

### Schema 语句校验与执行规则

在模块初始化阶段，数据库模块先全量校验 schema slot 上的每一份贡献，再执行任何 SQL：

1. 每份贡献必须是稠密数组，且每个元素结构上符合 `SqlStatement`（字符串 `kind` 与 `sql`）或 `ExpandStep`（非空字符串 `name` 与同步函数 `up`）。采用结构化校验以兼容插件自带独立 SDK 副本带来的跨 bundle `instanceof` 差异。
2. 只要有任一贡献非法，在执行任何兄弟 schema 之前直接失败。
3. 任意贡献集合中出现重复的 `ExpandStep` 名称时，在执行声明式 DDL 之前直接拒绝。
4. 由于底层连接与 savepoint 帧是同步的，`ExpandStep` 回调必须同步；回调仅接收在同步调用结束即失活的窄查询句柄 `Db`（仅 `prepare` 与 `exec`，无 `close()`），异步函数或返回 `Promise` 会被拒绝。
5. 声明式 DDL 在单个 savepoint 内按 `CreateTable` -> `AddColumn` -> `CreateIndex` -> `DropIndex` -> 其他 `SqlStatement` 顺序执行。`AddColumn` 阶段仅把 SQLite 的 `duplicate column name:` 视作幂等跳过；其他任何错误都会中止并回滚整个声明式 savepoint。
6. 每个 `ExpandStep` 以 `swapSafe: true` 写入共享的只前进具名迁移账本（`schema_migrations`），步骤逻辑与账本记录在同一个 savepoint 内原子提交。

### 只前进具名迁移、HMR 回滚与 v0.3.0 前兼容隔离

具名迁移（[PRFC-0007](./PRFC-0007-schema-migrations.zh.md#reference-level-explanation)）采用严格只前进（forward-only）的 `schema_migrations` 账本（以不可变名称而非递增整数编号为键），避免并行分支与插件之间的编号冲突：

- **移除破坏性 `down` 与 `rollbackTo`**：SQLite 恢复依靠备份文件与 expand-contract 向前演进，不提供破坏性删表/删列的 `down` 回滚路径。
- **容忍未知条目的共享账本**：账本对插件、新版本或历史 0.2.x 版本留下的未知名称一律忽略而不报错，使 HMR 回滚与各插件独立的 `ExpandStep` 和平共处。
- **热路径契约隔离**：破坏性或收缩性契约迁移（`swapSafe: false`）绝不通过 schema slot 或热切换路径执行，必须延迟到冷重启独占数据库时运行。
- **schema slot 无删表原语**：热切换或卸载插件时保留持久化数据表，不冒险删除用户数据。
- **集中隔离的 v0.2.x 兼容桥（`compat.ts`）**：所有无法纳入声明式 `DbModule.schemas` 的 v0.2.x 升级兼容逻辑（启动前 `sessions.last_active_at` 回填以及废弃表 `goal_state` / `org_chat_*` 的清理）统一收口在 `packages/server/src/hmr/compat.ts`，计划在 **v0.3.0** 整文件删除。

### 嵌套 savepoint 协议

Savepoint 帧采用单调唯一命名（`sp_<n>`），确保任意调用栈深度下的嵌套调用互不冲突。正常返回时执行 `RELEASE SAVEPOINT`；抛出异常时先 `ROLLBACK TO SAVEPOINT` 再 `RELEASE SAVEPOINT`，仅在外层事务已回滚导致清理报错时忽略次生错误，保证原始异常完整向上传播。

## Invariants
[invariants]: #invariants

### 宿主独占连接生命周期

> 跨每一次[热切换](./PRFC-0002-hmr.zh.md#guide-level-explanation)，宿主运行时始终独占数据库连接的生命周期，模块树只获得查询访问能力。

连接由宿主创建并最终关闭，发布给模块树的数据库能力绝不暴露连接销毁接口。若允许任意平台模块或插件关闭或替换共享句柄，会直接破坏兄弟仓库的 prepared statement 并击穿 HMR 隔离。

### 零选项去中心化 schema 初始化

> 无论[模块](./PRFC-0001-module.zh.md#guide-level-explanation)与[插件](./PRFC-0003-plugin.zh.md#guide-level-explanation)如何组合，数据库模块始终保持零选项，并在向任何消费者发布查询能力之前应用全部贡献的领域 schema。

表结构定义归属数据所属的领域模块，而非基础数据库层；数据库模块不承载宿主特有的启动期钩子或跳过列表。破坏这一不变量会把 L1 数据库边界与上层插件编排重新耦合，引回启动循环依赖。

### 热切换仅扩展安全

> 跨任意失败的[热切换](./PRFC-0002-hmr.zh.md#guide-level-explanation)或回滚，经由数据库 slot 应用的 schema 贡献必须保证既有表与列仍可被上一世代正常读写。

Schema slot 上的原语只允许扩展表/列、操作派生索引或执行具名扩展步骤，且迁移账本容忍未来版本留下的未知条目。在热路径中删表、删列或新增无默认值的必填列，会在回滚瞬间导致旧世代崩溃并带来用户数据丢失风险。

### 外部访问零迁移

> 外部进程访问运行中服务端的数据库时，绝不执行任何 schema 变更或迁移。

短生命周期 CLI 工具和状态探针必须严格使用仅打开已存在或只读模式。外部进程版本可能高于运行中服务端，一旦执行 DDL 就会在活跃 prepared statement 下篡改表结构，或把只读探测变成建库副作用。

## Drawbacks
[drawbacks]: #drawbacks

- **非类型化 `SqlStatement` 依赖自律**：由于 `SqlStatement` 保持开放，贡献者理论上可以在 `new SqlStatement(...)` 中写入破坏性语句绕过仅扩展纪律；逃生舱的约束依靠评审而非内置 SQL 解析器。
- **共享表命名空间**：所有领域与插件共享同一 SQLite schema 命名空间，没有自动表名前缀改写。当前依赖命名约定避免冲突，不可信第三方插件间的强隔离仍是待解问题。
- **按域声明的样板开销**：拆出巨型 schema 文件后，每个领域库需维护各自的 schema 组件，隔离单测也需要显式传入用到的 schema 列表。
- **列顺序追加差异**：与 [PRFC-0007](./PRFC-0007-schema-migrations.zh.md#drawbacks) 指出的一致，`AddColumn` 总把新列追加到表尾，因此从旧库升级上来的数据库与全新创建的数据库物理列顺序可能不同，语义等价但顺序不完全一致。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **无正则的类型化标记类 vs. 原始 SQL 字符串静态嗅探**：用正则解析任意 SQLite DDL（注释、引号标识符、触发器、多语句）非常脆弱，最终会演变成难以维护的自研 SQL 解析器。类型化标记类让分阶段执行精确且零解析开销，同时保留 `SqlStatement` 作为视图、触发器与未来 SQLite 特性的开放入口。
- **单一共享数据库 vs. 每插件独立 SQLite 连接**：每个插件开一个数据库文件会成倍增加 WAL 文件、文件描述符、备份复杂度与跨表关联成本，而大量插件只需要很少的表甚至不需要数据库。单一共享连接把资源开销锁在常数级。
- **结构化 SQL 表 vs. 通用 `plugin_kv` 存储**：强迫插件使用键值表会丧失关系查询、索引、外键与 SQLite 生态工具，因此 `plugin_kv` 延后为可选便利层，而非结构化表的替代品。
- **零选项数据库模块 vs. 启动前预跑部分 schema**：向数据库模块传跳过集、插件阶段分区和内置后置回调会把上层编排泄露到 L1。把启动插件清单决定移出数据库才能彻底消除循环。

## Prior art
[prior-art]: #prior-art

- **Expand / contract（并行演进）数据库迁移模式**：零停机滚动发布的经典实践（亦见 [PRFC-0007](./PRFC-0007-schema-migrations.zh.md#prior-art)）。HMR 面对同类约束但回滚窗口更短：新世代可能在数秒内在进程内回退到旧代码。
- **SQLite 嵌套 `SAVEPOINT` 语义**：SQLite 原生支持活跃事务内的嵌套具名保存点，是跨独立仓库组合事务边界的标准机制。
- **模块化插件 schema 注册**（如 WordPress / Drupal / Backstage 插件数据库注册表）：各领域模块向共享账本注册自身迁移，以模块/步骤名为键而非全局单调整型版本号。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **第三方插件的表名冲突治理**：两个独立第三方插件可能都声明同名未加前缀的表（如 `auth` 或 `items`）。在开放大规模第三方生态前，需确定仅靠包前缀约定还是引入静态/机械化命名空间约束。
- **何时为插件分配独立数据库文件**：高吞吐或海量数据的插件未来可能需要独立 SQLite 文件；准入标准与统一备份语义不在本 RFC 范围内。
- **轻量 `plugin_kv` 辅助层**：仅为保存少量配置的简单插件是否提供共享库上的键值封装，留待后续讨论。

## Future possibilities
[future-possibilities]: #future-possibilities

- **插件表名前缀规范或静态清单检查**：无需运行时 SQL 解析，即可通过构建期检查要求第三方插件为其表名带插件前缀。
- **独立的次级数据库句柄**：高吞吐子系统（如分析 trace 或集群缓存）可复用同一套零选项数据库模块、类型化 schema 原语与 savepoint 契约挂载独立句柄。
- **v0.3.0 移除历史兼容桥**：待 v0.2.x 数据库退出支持升级窗口后，直接删除 `packages/server/src/hmr/compat.ts` 及其在宿主启动路径中的两处调用，彻底清零历史迁移胶水。

---

## Changes

### v1.1.0

- 统一采用严格只前进的 `schema_migrations` 账本（移除破坏性 `down` / `rollbackTo`），为 `ExpandStep` 与 `Migration` 回调收窄并限定作用域的 `Db` 句柄，并将全部 v0.2.x 数据库兼容桥集中收口至 `packages/server/src/hmr/compat.ts`（计划在 v0.3.0 删除）。

### v1.0.0

- 初始版本：定义宿主独占的 HMR SQLite 连接生命周期、零选项去中心化 `DbModule` schema slot、类型化仅扩展 SQL 语句标记以及可组合 savepoint 事务。
