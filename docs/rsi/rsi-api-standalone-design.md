# RSI API 独立进程与 A 方案架构设计

> 状态：已实施（2026-12-01）。本文档锁定架构、存储边界、接口契约与重构顺序；代码迁移已随 PR [#1985](https://github.com/Prism-Shadow/penguin-harness/pull/1985) 落地——`c092c6a1f` 将 RSI 拆为独立 `packages/rsi-server` 与 `packages/rsi-adapter`，`95baec322` 同步落地页、changelog 与本文档，`packages/server` 已恢复为相对 main 零改动。

## 1. 背景与目标

现有 `feat/rsi-api`（PR #1985）将 RSI API 作为 `RsiModule` 挂载在 Penguin 主服务端（`packages/server`）内部，带来四处结构耦合。

1. **进程与路由混用。** `packages/server/src/rsi/module.ts` 将 `/api/rsi/v1` 和 `/api/projects/:projectId/rsi` 挂进 Penguin 主 HTTP 树，迫使 `packages/server/src/app.ts` 与 `packages/server/src/http/app.ts` 为 RSI 编写 `isRsiPath`、`rsiBodyLimitBytes` 和 `rsiErrorResponse` 特判。
2. **端口冲突。** PRFC-0028 与 `/rsi-api` 落地页将默认地址写成 `127.0.0.1:7364`，与 Penguin 主服务默认端口（`packages/core/src/internal/ports.ts` 中的 `DEFAULT_SERVER_PORT = 7364`）重叠。
3. **数据库与生命周期耦合。** `library/db/src/migrations/steps/2026-11-30-rsi-tables.ts` 将 8 张 `rsi_*` 表写入 Penguin 主库 `web.db`，同时在 `library/project` 与 `packages/server/src/services/project-service.ts` 注入 `ProjectRsiCleanup` 级联清理钩子。
4. **L2 与 L3 角色混淆。** `packages/server/src/rsi/routes.ts` 将 L3 平台接收端 `POST /traces/push` 与 L2 来源机 Adapter 路由混挂在同一路由组下，靠 `requireNativePenguin` 特判区分，且在 8 张表里混放了 5 张 L3 平台表与 3 张 L2 写回账本表。

本次改造确立四项已拍板的架构决策。

- **双独立进程包（形态 1）。** 拆分为 L3 独立平台进程 `packages/rsi-server` 与 L2 独立多驱动适配器进程 `packages/rsi-adapter`，两者各自拥有独立端口、独立 SQLite 数据库与单实例锁。
- **独立服务路由前缀 `/v1`。** 彻底去掉 `/api/rsi` 前缀，协议端点统一使用 `/v1/*`，L3 平台管理端使用 `/admin/v1/*`，健康检查使用 `/healthz`。
- **A 方案对称接入。** Penguin 自身通过 `packages/rsi-adapter` 的 `penguin` 驱动作为普通 L2 来源接入 L3，与后续 M2 的 `codex` 驱动、Claude Code、OpenCode 共享同一套协议边界与写回引擎。
- **Penguin 主仓零侵入。** `packages/server`、`library/db` 与 `library/project` 相对 `upstream/main` 恢复零改动，原有 `library/rsi` 拆解迁移，不再留在服务端领域库层。

## 2. 总体拓扑与职责边界

```text
  [Penguin Server :7364]             [Codex CLI / 其他外部 Harness]
            |                                       |
      ~/.penguin/data                         ~/.codex 等本地目录
   (只读 web.db + JSONL + skills/)             (app-server / rollout)
            v                                       v
  [rsi-adapter --harness penguin]    [rsi-adapter --harness codex]   <-- L2 来源机进程 (默认 127.0.0.1:7374)
  ~/.penguin/rsi-adapter/            ~/.penguin/rsi-adapter/<profile>/   独占本地队列与 3 张 Skill 写回账本表
            |                                       |
            +-------------------+-------------------+
                                |
              出站 POST /v1/traces/push (ingest Bearer)
              双向入站 GET/POST /v1/{info,traces/*,skills/*,hooks*,eval/run} (control Bearer)
                                v
                   [rsi-server (默认 127.0.0.1:7373)]                <-- L3 独立平台进程
                   ~/.penguin/rsi-server/rsi.db + blobs/                 独占 5 张平台表与快照正文
                                ^
                                |  /admin/v1/* (admin Bearer, CLI/运维)
                                |  /console/v1/* (作用域 console Bearer, 独立实验工作台)
              [独立插件 rsi-experiment-workbench / CLI]
```

五个包各自只承担单一职责。

| 包路径 | npm 包名 | 可见性 | 职责 |
| --- | --- | --- | --- |
| `packages/rsi-protocol` | `@prismshadow/rsi-protocol` | `private: true` | 共享纯协议类型、RFC 8785 JCS、6 种域分离 SHA-256、8 步 `VerificationProof` 校验、五域可见性过滤、SkillBundle 校验与 `revision` 仲裁（零第三方运行时依赖） |
| `packages/rsi-eval-cell` | `@prismshadow/rsi-eval-cell` | `private: true` | 共享隔离评测 cell：Docker `codex exec`、work/CODEX_HOME/tmp 三根目录、artifact 摘要、外部进程终止与摘要 helper；由 L2 adapter 与 L3 platform mirror Runner 复用 |
| `packages/rsi-server` | `@prismshadow/rsi-server` | `private: true` | L3 独立平台进程，提供 `POST /v1/traces/push`、`/admin/v1/*` 与 `/healthz`，独占 `rsi.db` 与内容寻址 `blobs/` |
| `packages/rsi-adapter` | `@prismshadow/rsi-adapter` | `private: true` | L2 独立来源机进程，提供 10 个 Adapter 协议方法与通用 Skill 原子写回/回滚引擎，首期内置 `penguin` 驱动，M2 直接新增 `codex` 驱动 |
| `packages/server` | `@prismshadow/penguin-server` | 现有主服务 | 零改动，不依赖任何 RSI 包，不挂载任何 RSI 路由，不持有任何 `rsi_*` 表 |

## 3. 端口、数据目录与数据库拆分

### 3.1 端口与目录分配

主干代码库已占用 `7364` 到 `7372`（见 `packages/core/src/internal/ports.ts` 与各 `vite.config.ts`）以及远端测试端口 `7376`。独立进程避开全部已占区间。

| 进程 | 默认监听地址 | 环境变量 / 参数覆盖 | 默认数据目录 | 数据目录覆盖 |
| --- | --- | --- | --- | --- |
| Penguin Server | `127.0.0.1:7364` | `HOST` / `PORT` | `~/.penguin/data` | `PENGUIN_HOME` |
| `rsi-server`（L3） | `127.0.0.1:7373` | `RSI_SERVER_HOST` / `RSI_SERVER_PORT` / `--host` / `--port` | `~/.penguin/rsi-server` | `RSI_SERVER_HOME` / `--data-dir` |
| `rsi-adapter`（L2） | `127.0.0.1:7374` | `RSI_ADAPTER_HOST` / `RSI_ADAPTER_PORT` / `--host` / `--port` | `~/.penguin/rsi-adapter` | `RSI_ADAPTER_HOME` / `--state-dir` |

### 3.2 SQLite 独立初始化

`packages/rsi-server` 与 `packages/rsi-adapter` 均不依赖 `@prismshadow/penguin-library-db` 和 `@prismshadow/penguin-core/kernel`。两者使用与 `library/db/src/database.ts` 一致的 `process.getBuiltinModule("node:sqlite")` 加载内置 `DatabaseSync`（避免 `tsup` 打包处理 `node:` scheme 报错），建库后按序执行三条 Pragma。

```sql
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;
```

每个数据库自带极简 `schema_migrations(name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)` 迁移表（当前 M1 逐条执行 DDL，后续硬化需按步包进显式事务）。

### 3.3 8 张表按状态所有者物理拆分

既有 `2026-11-30-rsi-tables.ts` 中的 8 张表原本就没有任何指向 `projects`、`users` 或 `agents` 的外键。按 L3 与 L2 归属拆分后，所有外键均闭合在各自数据库内。

#### L3 `rsi.db`（5 张表，位于 `~/.penguin/rsi-server/rsi.db`）

| 表名 | 主键 / 唯一约束 | 用途 |
| --- | --- | --- |
| `rsi_sources` | `PRIMARY KEY (source_id)` | 注册连接、`project_id` 与 `agent_id` 不透明标签、`harness_type`、能力位、`default_visibility` 与 `endpoint_url` |
| `rsi_tokens` | `PRIMARY KEY (token_id)`，`UNIQUE (token_hash)` | 外键指向 `rsi_sources(source_id) ON DELETE CASCADE`，存 `ingest` / `control` 令牌哈希与 `scopes_json` |
| `rsi_sessions` | `PRIMARY KEY (source_id, session_id)` | 外键指向 `rsi_sources(source_id) ON DELETE CASCADE`，存最新 `stored_revision`、`sync_state`、双摘要、`visibility` 与 `gaps` |
| `rsi_revisions` | `PRIMARY KEY (source_id, session_id, revision)` | 外键指向 `rsi_sessions ON DELETE CASCADE`，存 `header_json` 与 `blob_sha256` |
| `rsi_revision_pins` | `PRIMARY KEY (pin_id)` | 外键指向 `rsi_revisions ON DELETE RESTRICT`，冻结 Benchmark 引用修订，防止被清理 |

快照正文按内容寻址存放在 `~/.penguin/rsi-server/blobs/<content_sha256>.json`。由于只有 `rsi-server` 单进程写 `rsi.db` 与 `blobs/`（由 `~/.penguin/rsi-server/server.lock` 独占保护），`RsiBlobStore` 的 `DIGEST_LOCKS` 锁与事务提交在进程内完全自洽，彻底消除跨进程写锁隐患。

#### L2 `state.db`（3 张 Skill 写回表 + 离线队列，位于 `~/.penguin/rsi-adapter/state.db`，M2 可按 `<profile>` 隔离）

| 表名 | 主键 | 用途 |
| --- | --- | --- |
| `skill_epochs` | `PRIMARY KEY (source_id, agent_id)` | 记录回滚代次，每次成功 `skills.rollback` 递增 `epoch` |
| `skill_push_receipts` | `PRIMARY KEY (source_id, agent_id, request_id, epoch)` | 记录 `skills.push` 幂等回执与 `payload_sha256`，跨重启可重放 |
| `skill_backups` | `PRIMARY KEY (backup_id)` | 记录备份目录路径、manifest、前后摘要与 `restored_at`，支持崩溃后启动对账 |
| 离线推送队列与游标表 | `PRIMARY KEY (source_id, session_id[, ...])` | `sessions`、`records`、`revisions`、`spool`、`hooks`（M1 Penguin 驱动只需启用 Skill 账本与会话修订记录，M2 Codex 驱动复用同一套库结构补全队列与 Hook） |

## 4. `packages/rsi-server`（L3 独立服务端）详细设计

### 4.1 模块布局

```text
packages/rsi-server/
  package.json          # private: true, bin: { "penguin-rsi-server": "./dist/bin.js" }
  tsconfig.json
  tsup.config.ts        # format: ["esm"], target: "node24", platform: "node"
  src/
    bin.ts              # CLI 入口: serve / status / token
    config.ts           # 环境变量与参数解析 (RSI_SERVER_HOST/PORT/HOME/ADMIN_TOKEN)
    lock.ts             # <dataDir>/server.lock 单实例锁与 <dataDir>/admin-token (0600) 生成
    db.ts               # node:sqlite 打开 rsi.db 与 5 表迁移
    store/
      types.ts          # RsiStore 接口与 5 表行类型 (无 kernel 装饰器)
      repo.ts           # 5 表同步 SQLite 实现 (剥离 skill 账本方法)
      blob-store.ts     # 内容寻址 <dataDir>/blobs/<sha256>.json 与 DIGEST_LOCKS
    service/
      ingest.ts         # RsiIngestService (纯构造注入 { store, blobs, now })
      keys.ts           # SHA-256 token 生成与哈希
      validate.ts       # capabilities / connection_modes / visibility 校验
    http/
      app.ts            # 根 Hono 应用, 挂 /healthz, /v1, /admin/v1, 全局 bodyLimit 与 onError
      edge.ts           # RsiErrorEnvelope 统一映射与请求体上限 (16 MiB / 68 MiB)
      gate.ts           # Source Bearer 鉴权 (ingest / control) 与 Admin Bearer 鉴权
      receiver-routes.ts # POST /v1/traces/push
      admin-routes.ts   # /admin/v1/* 平台管理接口
  test/
    repo.test.ts
    blob-store.test.ts
    ingest.test.ts
    admin.test.ts
```

### 4.2 HTTP 端点与鉴权规则

所有写接口均强制 `Content-Type: application/json`，不读 Cookie，不设通配 CORS。

#### 协议接收端（`/v1`）

| 方法与路径 | 鉴权 | 体长上限 | 错误信封 | 行为 |
| --- | --- | --- | --- | --- |
| `POST /v1/traces/push` | `Authorization: Bearer <ingest_token>`（角色 `ingest`，scope `traces:push`，且 `token.source_id === body.source_id`） | `16 MiB` | `RsiErrorEnvelope` | 执行三分支 `revision` 仲裁，先落 blob 再提交 SQLite 事务，成功后返回 `stored` / `duplicate` / `stale_ignored` |
| `* /v1/*` 其他路径 | 无 | 默认 | `404 RsiErrorEnvelope` | 明确返回 JSON 错误，说明 L3 不承载 L2 Adapter 方法 |

#### 平台管理端（`/admin/v1`）

鉴权统一校验 `Authorization: Bearer <admin_token>`（常量时间比对）。启动时若未传入 `RSI_ADMIN_TOKEN`，进程自动在 `<dataDir>/admin-token` 生成 32 字节随机令牌并设权限 `0600`（Windows 限制当前用户 ACL），每次重启复用同一持久化令牌文件（命令行轮换作为后续运维硬化项）。

| 方法与路径 | 职责 | 相对原 `admin-routes.ts` 的变化 |
| --- | --- | --- |
| `GET /admin/v1/sources` | 按可选 `?project_id=` 列出已注册来源 | 由路径参数 `:projectId` 改为查询过滤参数 |
| `POST /admin/v1/sources` | 注册或更新来源（含 `source_id`、`project_id`、`agent_id?`、`harness_type`、`endpoint_url?` 等） | 不再调用 Penguin `AgentConfig.exists`，只做 ID 格式正则校验 |
| `DELETE /admin/v1/sources/:sourceId` | 删除来源及其 tokens、sessions、revisions，并清理无引用 blobs（若存在 pin 返回 `409 revision_pinned`） | 不再跨进程删除宿主机 `.rsi-backups/` 目录 |
| `GET/POST/DELETE /admin/v1/sources/:sourceId/tokens[/:tokenId]` | 查询、签发、吊销 `ingest` / `control` 令牌 | 去掉 `requireHuman` 依赖，由 Admin Bearer 保护 |
| `GET /admin/v1/sessions` | 按 `?project_id=` / `?source_id=` 分页列出已入库会话 | 同原语义 |
| `POST /admin/v1/sessions/import` | 平台内部导入（接收已拉取的快照载荷，走与 `POST /v1/traces/push` 相同的合并事务，体长上限 `68 MiB`） | 保持 pull 与 push 合并路径完全一致 |
| `GET /admin/v1/sessions/:sourceId/:sessionId` | 读取最新修订与完整 `records` | 同原语义 |
| `GET /admin/v1/sessions/:sourceId/:sessionId/revisions[/:rev]` | 读取修订列表（附 pins）或指定修订正文 | 同原语义 |
| `POST /admin/v1/sessions/:sourceId/:sessionId/revisions/:rev/pin` | 为 Benchmark 冻结指定修订 | 同原语义 |
| `DELETE /admin/v1/pins/:pinId` | 解除指定 pin | 同原语义 |
| `DELETE /admin/v1/sessions/:sourceId/:sessionId/revisions/:rev` | 清理历史修订与无引用 blob（命中 pin 返回 `409 revision_pinned`，命中最新版返回 `409 revision_is_latest`） | 同原语义 |

#### 健康检查（`/healthz`）

- `GET /healthz` 返回 `200 { ok: true, service: "rsi-server", protocol_version: "v1" }`，不返回任何路径、令牌或业务数据。

## 5. `packages/rsi-adapter`（L2 独立 Adapter 与 A 方案 Penguin 驱动）详细设计

### 5.1 为什么用多驱动 Adapter 包统一 M1 与 M2

独立来源机守护进程内置 HTTP 路由、Bearer 鉴权、`skill_epochs` / `skill_push_receipts` / `skill_backups` 持久化与五步写回保护链。本次直接建立 `packages/rsi-adapter`（`@prismshadow/rsi-adapter`），把协议外壳与驱动接口拆干净。

- 公共外壳负责 `/v1/*` Hono 路由、`control` Bearer 鉴权、`RsiErrorEnvelope` 错误边界、五步 Skill 原子写回与回滚事务引擎、本地 `state.db` 与出站 `traces.push` 客户端。
- 驱动接口 `HarnessDriver` 只实现各 Harness 独有的差异点（枚举会话、读取并归一化为 `AmspRecord[]`、解析 Skill 根目录、可选 Hook 与 `eval.run`）。
- 首期（M1 重构）内置 **`penguin` 驱动**，保持完整的 7/11 协议闭环。后续 M2 在同一包内新增 **`codex` 驱动**，直接复用全部外壳与写回账本，零重复造轮子。

### 5.2 模块布局与驱动接口

```text
packages/rsi-adapter/
  package.json          # private: true, bin: { "penguin-rsi-adapter": "./dist/bin.js" }
  tsconfig.json
  tsup.config.ts
  src/
    bin.ts              # CLI 入口: M1 提供 serve / push-once / status (M2 补 init / doctor)
    config.ts           # M1 解析环境变量与 CLI 参数; M2 补 config.toml 与凭据文件读写
    db.ts               # node:sqlite 打开 <stateDir>/state.db (3 张 Skill 表 + 修订记录; M2 可按 <profile> 隔离)
    skills/
      store.ts          # skill_epochs / skill_push_receipts / skill_backups 读写
      engine.ts         # 通用五步原子写回、staging/backup swap、文件锁、回滚与重启对账
    http/
      app.ts            # L2 Hono 根应用, 挂 /v1/* 与 /healthz, bodyLimit 20 MiB
      gate.ts           # control Bearer 校验 (control:read / skills:write / hooks:* / eval:run)
      routes.ts         # GET /v1/info, POST /v1/traces/{list,pull}, POST /v1/skills/{pull,push,rollback}, /v1/hooks*, /v1/eval/run
    push/
      client.ts         # 出站 POST <l3_url>/v1/traces/push (携带 ingest Bearer)
    drivers/
      types.ts          # HarnessDriver 接口
      penguin/
        reader.ts       # 只读打开 <penguinDataDir>/web.db 查 sessions/trace_files, 直读 JSONL 分片与 subagentChildren
        status-overlay.ts # 可选: 读 <penguinDataDir>/api-token 调 GET /api/sessions/:id 获取实时 running 状态
        driver.ts       # 组装 PenguinDriver (traces + skillsDir 解析; hooks/eval 能力位为 false)
  test/
    skill-engine.test.ts
    penguin-driver.test.ts
    http-routes.test.ts
    # e2e-loop.test.ts  # 计划于 M2/PR-R3 补齐真实拉起 rsi-server + rsi-adapter 的完整闭环测试
```

### 5.3 A 方案核心验证结论（Penguin 驱动为何走直读磁盘而非纯 HTTP）

调研核实了 Penguin 主服务现有接口与磁盘行为，结论如下。

1. **现有 HTTP API 无法单独满足协议契约。**
   - `/api/amsp/v1/sessions/*` 仅放行 `client === "api"` 的会话，无法读取 Web、CLI 或 Workbench 会话（`packages/server/src/amsp/gate.ts:122`）。
   - `GET /api/sessions/:id/subagents` 内部调用 `TraceService.ownedSubagents`，会过滤掉早于父会话创建时间的 fork 指针，而 RSI 协议需要完整子引用 `subagentChildren`（`library/trace/src/trace-service.ts:522`）。
   - `POST /api/projects/:p/agents/:a/skills/archive` 内部调用 `replaceSkillDirectory`，先 `fs.rm` 删除原目录再 rename，无备份、无 `base_hashes` 乐观锁、无 `VerificationProof` 校验、无 `request_id` 幂等，且不存在回滚接口（`packages/core/src/state/agent-state.ts:596-597`）。
   - `<root>/api-token` 在 Penguin 每次重启时轮换（`library/auth/src/api-token.ts:12`）。
2. **直读磁盘 + 只读 `web.db` 可实现 100% 协议等价且对 Penguin 零侵入。**
   - `<penguinDataDir>/web.db` 运行在 SQLite WAL 模式，支持多进程并发只读打开（`library/db/src/database.ts:43-58`）。Penguin 驱动通过只读 `DatabaseSync(webDbPath, { readOnly: true })` 查询 `sessions` 与 `trace_files`，再按分片顺序直读 `projects/<p>/agents/<a>/traces/<yyyy-mm-dd>/<sessionId>_NNN.jsonl`。
   - Penguin 主服务**不在内存中缓存 Skill**，`packages/core/src/agent.ts:617` 在每次打开上下文或压缩时直接从磁盘读取 `listInstalledSkills`。因此 Adapter 通过 `.rsi-staging` 与 `.rsi-backups` 原子替换 `agent_state/skills/<name>` 后，Penguin 下一次运行立即生效。
   - Penguin 的 `AgentStateRepo`（`agent_state.git`）**只追踪 `workbenches/<id>`，从不追踪 `skills/`**（`library/workbench/src/repo.ts:3-6`），因此 Adapter 修改 `skills/` 不会破坏任何 Git 历史。
   - 实时 `running` / `idle` 状态仅存在于 Penguin 内存中的 `SessionManager`。磁盘读法默认记为 `idle`，并支持可选开启 `status-overlay`（读 `<penguinDataDir>/api-token` 尽力调用 `GET /api/sessions/:id`，失败静默回退 `idle`）。
3. **两个必须落进实现的边界保护。**
   - **活跃分片半行容错。** 读取 Penguin 正在追加的 JSONL 分片时，忽略未以换行结束的最后一行并标记 `integrity.torn_tail = true`，禁止因半行导致整个会话读取失败。
   - **Skill 写回文件锁。** Adapter 内部使用同目录锁文件串行化同一 `(projectId, agentId, skillName)` 的写回与回滚，并在 swap 前二次核对 `base_hashes`。需在文档中明示约束：若用户在同一毫秒通过 Penguin Web UI 手动覆盖同一个 Skill，两进程间无跨进程硬互斥，由乐观锁尽可能拦截，不为此侵入修改 `packages/server`。

### 5.4 L2 路由能力一致性（顺手消灭原 `routes.ts` 的坑）

原 `packages/server/src/rsi/routes.ts` 中 `infoOf` 直接回显数据库里任意填的 `capabilities`，导致 `/info` 可能声称支持 `hooks` / `eval`，实际调用却返回 `501`。在 `packages/rsi-adapter` 中：

- `GET /v1/info` 的 `capabilities` 由当前激活的 `HarnessDriver` 与本地配置共同计算（Penguin 驱动恒定声明 `hooks.install: false`、`hooks.events: []`、`eval.run: false`），保证声明与路由行为严格一致。
- 调用未声明能力（如 Penguin 驱动下的 `/v1/hooks*` 与 `/v1/eval/run`）在通过 `control` 鉴权与 scope 校验后统一返回 `501 unsupported_capability`；未知路径返回 `404`。

## 6. M3 工作台零侵入对接与企业安全边界（2026-12-02 修订）

> 修订说明：原设计拟让内置 `@penguinharness/rsi-workbench` 的 Node 处理函数直读 `~/.penguin/rsi-server/admin-token` 调 `/admin/v1/*`。经安全复核，**该方案已废除**——Penguin 中已安装的工作台副本位于 Agent 可写目录 `agent_state/workbenches/`，且 handler 以非沙箱 Node 代码运行在主服务进程内，把全局 `admin-token` 交给工作台等价于向被测 Agent 暴露跨 Project 根凭据。详细融合规范见 [M2/M3 企业级融合规范](rsi-api-m3-fusion-spec.md)。

M3 对接确立以下零侵入边界：

1. **独立 App Center 插件形态。** 以 `Prism-Shadow/penguin-harness-apps#48`（`@penguinharness/rsi-experiment-workbench`）演进为独立可选插件，不改动内置 `@penguinharness/rsi-workbench`（`workbenches/benchmark`），也不向 `packages/server` 新增 RSI 代理路由。
2. **实验编排器下沉至 `packages/rsi-server`（L3）。** 四阶段实验状态机（基准、诊断、候选生成、盲测）、官方 Benchmark + `.rsi/` sidecar 管理、Ed25519 `VerificationProof` 签发与 SSE 运行事件流直接落地在 L3，提供受控的 `/console/v1/*` 端点；`packages/server/src/workbenches/harness-types.ts` 原生支持工作台 Node 侧 `fetch` 与 `WorkbenchResponse.stream`（SSE）透传。
3. **作用域 `console` token 与传输隔离（方案 C）。**
   - L3 在 `rsi_tokens` 新增 `role = "console"`，强制绑定 `(project_id, agent_id?)` 与细粒度 scopes（`experiment:read`、`experiment:run`、`skills:deploy_approved`、`skills:rollback`，默认不授予 `skills:override` 与 `tokens:manage`）。
   - 工作台安装实例独立配置 `{ l3_url, console_token }`（或同机 `host.socketPath()`），缺配置直接 fail closed（503），非 loopback 地址强制 `https://`；前端 iframe 仍只访问相对路径 `../api/*`。
   - 另行以独立小 PR（`PR-H1`）为 `WorkbenchRequest` 增加可选 `caller?: { userId, role, via }`，合入后工作台自动叠加 `human + owner` 前置拦截与审计 `actor` 记录，但 RSI 栈本身不依赖主仓改动即可保证核心安全边界。

## 7. 减法清单与 PR 拆分路线

实施遵循“先减法、再拆分、小步验证”的顺序。

### 7.1 必须从 `feat/rsi-api` 撤回的全部 Penguin 主仓侵入

以下文件恢复到 `upstream/main` 状态（零 diff）。

- `packages/server/src/rsi/*`（11 个文件）
- `packages/server/src/platform.ts`、`packages/server/src/app.ts`、`packages/server/src/http/app.ts`、`packages/server/src/services/project-service.ts`
- `packages/server/package.json`、`packages/server/tsconfig.json`、`packages/server/tsup.config.ts`
- `packages/server/test/rsi-ingest.test.ts`、`packages/server/test/rsi-native-adapter.test.ts`、`packages/server/scripts/verify-rsi-codex-loop.ts`
- `library/db/src/schema.ts`、`library/db/src/migrations/index.ts`、`library/db/src/migrations/steps/2026-11-30-rsi-tables.ts`、`library/db/test/db-migration-steps.test.ts`、`library/db/test/db-migrations-fixtures.ts`、`library/db/test/db-rsi-migration.test.ts`
- `library/project/src/ports.ts`、`library/project/src/project-service.ts`
- `library/rsi/*`（整个目录移除，L3 所需的 5 表 repo 与 blob-store 去装饰器后迁入 `packages/rsi-server`）

注意：主干既有的 `packages/server/src/services/rsi-workbench-migration.ts` 与 `packages/server/test/rsi-workbench*.test.ts` 属于 `@penguinharness/rsi-workbench` 工作台，保持不动。

### 7.2 拆分后的 PR 栈与依赖关系

```text
upstream/main
├── PR #1978 (docs/prfc-0028-rsi-api)   独立进程 + /v1 路由 + Ed25519 VerificationProof 签名修订
├── PR #1979 (feat/rsi-api-landing)     同步改用 /v1、区分 L3 :7373 与 L2 :7374，并修复 5 处字段漂移
├── PR-H1 (独立可选主仓 PR)              为 WorkbenchRequest 补可选 caller?: { userId, role, via }
└── 运行时拆分（替代 22.9k 行的单个 PR #1985）
    ├── PR-R1: packages/rsi-protocol（纯协议库 + Ed25519 Proof 签发/验签 + 标准测试向量）
    │   ├── PR-R2: packages/rsi-server（L3 独立进程 + rsi.db + blobs + /v1/traces/push + /admin/v1/*）
    │   └── PR-R3: packages/rsi-adapter（L2 独立进程 + Skill 账本迁移至 stateDir + Penguin 驱动 + rollback 对账）
    │       └── M2 栈: 在 packages/rsi-adapter 内新增 codex 驱动（吸收 UEP #3 Docker/eval.run/async job + 队列/app-server/hooks）
    │           └── M3-PR1: L3 企业控制底座（AdapterClient HTTPS/SSRF + 加密 control token + console token + 审计日志 + TTL GC）
    │               └── M3-PR2: L3 Ed25519 Proof 签发 + 官方 Benchmark/.rsi/ sidecar + 4 阶段实验编排 + /console/v1/* + SSE
    │                   └── M3-PR3: 独立插件 @penguinharness/rsi-experiment-workbench（已落地 `plugins/rsi-experiment-workbench/`，PR #48 接入 L3，补灰/黑盒与仅推模式）
```

## 8. 验收标准（实施阶段门禁）

设计获批并开始实施后，所有改动须同时满足以下五项硬门禁。

1. **零侵入检查。** `git diff upstream/main -- packages/server library/db library/project` 输出为空。
2. **协议测试。** `pnpm --filter @prismshadow/rsi-protocol test` 全部通过（既有 PRFC-0028 标准测试向量不变，因哈希域前缀不含 HTTP 路径）。
3. **L3 独立服务验证。** `pnpm --filter @prismshadow/rsi-server test` 全绿；空目录启动 `penguin-rsi-server serve` 能自动创建 `rsi.db`、`blobs/`、`server.lock` 与 `admin-token`，响应 `/healthz`、`/admin/v1/*` 与 `/v1/traces/push`。
4. **L2 Penguin Adapter 验证。** `pnpm --filter @prismshadow/rsi-adapter test` 全绿；对真实临时 Penguin 数据目录跑通 `traces.list`、`traces.pull`、`traces.push -> L3`、`skills.pull`、带合法 `VerificationProof` 的 `skills.push`、断电重启后幂等重放与 `skills.rollback` 逐字节恢复。
5. **跨平台工程门禁。** `pnpm format:check`、`pnpm lint`、`pnpm typecheck` 与 frozen-lockfile 安装全部通过，且 PR #1978 通过 `artspec check-rfcs`。
