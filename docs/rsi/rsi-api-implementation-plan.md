# RSI API (`/api/rsi/v1`) 实现方案

本文档面向 `feat/rsi-api` 工作树，总结 `PRFC-0028`（位于分支 `docs/prfc-0028-rsi-api` 的 `rfcs/PRFC-0028-rsi-api.zh.md`）在 PenguinHarness 现有代码库中的具体落地方案、可复用模块、必避坑点与 M1 到 M3 实施切分。

## 1. 当前基线与背景

- `feat/rsi-api` 当前基于 `main`（`4c3bf737b`），尚未包含运行时代码，也未合入 `rfcs/PRFC-0028-rsi-api*.md`。
- 已有制品分布在两条分支：
  - `docs/prfc-0028-rsi-api`：完整协议规范 `rfcs/PRFC-0028-rsi-api.zh.md` 与英文版。
  - `feat/rsi-api-landing`：`/rsi-api` 展示页及初版纯 TypeScript 类型 `packages/landing/src/lib/rsi-api-protocol.ts`（注意存在字段漂移，见第 5 节）。
- 仓库现有的 `@Module()` / `HttpModule.routes` 机制、`@prismshadow/amsp`、SQLite 命名迁移、`/api/amsp/v1` 公开协议路由模式和 `library/http/src/skill-import-limits.ts` 均可直接复用或作为范本。

## 2. 三层边界与 11 个标准接口

协议路由统一挂在 `/api/rsi/v1`，字段与错误码使用 `snake_case`，时间使用 UTC ISO 8601。除 `traces.push` 由 PenguinHarness RSI 接收端暴露外，其余 10 个方法由来源机上的薄 Adapter 暴露（原生 Penguin 自身也可作为 Adapter 暴露这 10 个方法）。

| 标准方法 | 提供方 | HTTP 路由（`/api/rsi/v1`） | 幂等性 | 凭据要求 |
|---|---|---|---|---|
| `harness.info` | Adapter | `GET /info` | 幂等 | `control:read` |
| `hooks.install` | Adapter | `POST /hooks` | 按 `hook_id` | `control` + `hooks:manage` |
| `hooks.status` | Adapter | `GET /hooks/status` | 幂等 | `control` + `hooks:read` |
| `hooks.uninstall` | Adapter | `DELETE /hooks/:hook_id` | 幂等 | `control` + `hooks:manage` |
| `traces.list` | Adapter | `POST /traces/list` | 幂等 | `control:read` |
| `traces.pull` | Adapter | `POST /traces/pull` | 幂等 | `control:read` |
| `traces.push` | RSI 接收端 | `POST /traces/push` | `revision` + 双摘要 | `ingest` token（绑定 `source_id`） |
| `skills.pull` | Adapter | `POST /skills/pull` | 幂等 | `control:read` |
| `skills.push` | Adapter | `POST /skills/push` | 按 `request_id` | `control` + `skills:write` |
| `skills.rollback` | Adapter | `POST /skills/rollback` | 按 `backup_id` | `control` + `skills:write` |
| `eval.run` | Adapter | `POST /eval/run` | 非幂等 | `control` + `eval:run` |

核心不变量：

1. 观察型 Hook 必须保持空 stdout 且返回 exit 0，本地持久队列上限默认 2 GB 或 14 天，满额停采并记录 `not_captured` gap，禁止静默覆盖旧数据。
2. 平台拉取历史（`traces.pull`）后在进程内直接走 `traces.push` 的同一套合并事务，由来源侧单一写者为 `(source_id, session_id)` 单调分配 `revision`。
3. 五域（`messages`、`tool_calls`、`skill_usage`、`subagents`、`raw_log`）四态（`available`、`partial`、`unavailable`、`unknown`）中，不可用或未知域必须省略字段并附带 `gaps`，严禁补 `0` 或 `[]`。
4. 线上 Skill 目录写回前必须依次通过包摘要自检、8 步 `VerificationProof` 校验、`request_id` 幂等校验、`base_hashes` 乐观锁校验、staging 与备份原子替换。
5. 所有错误统一返回 `{ error: { code, message, phase, retryable, repair_hint, details } }`，严禁在错误信封中泄露 Benchmark 私有评分细则。

## 3. 五层架构落点与复用清单

### 3.1 共享协议与纯校验包（建议新建 `packages/rsi-protocol` 或 `library/rsi`）

把所有与 HTTP 框架和 SQLite 无关的类型与确定性算法沉淀为一个零运行时依赖的包，供 Server、原生 Adapter、外部 Adapter（Codex / Claude Code / OpenCode）和 Landing 展示页共用。

- **记录类型**：直接复用 `packages/amsp/src/records/types.ts` 的 `AmspRecord` 联合类型，不复制一套记录定义。
- **RFC 8785（JCS）与 6 个域分离 SHA-256 公式**：
- **标准测试向量（写进首轮单元测试锁死实现）**：
  - `benchmark_content_sha256`: `69b2080f344fd0952d8e726cd6b9f112fa72c026e7122878c2179a8f6f651e0f`
  - `baseline.evaluation_id`: `b4e93e41db7fb9de7a77eafc02c22ae779a224e25ddbd1bfb0a9f788718f787a`
  - `candidate.evaluation_id`: `7083dc6bb4a8c256e766382f3125b83f06ec6f3ed480c1f33633ee24d836f34c`
  - `proof_sha256`: `85a28ed42a5d44b4bf9e6a267cd0dbde85cad04e5fe235fed844a654213ebbbf`
- `metadata_subset` **固定字段**：包含 `session_id`、`source_id`、`harness_type`、`harness_version`、`normalization`、`workspace`、`parent_session_id`、`forked_from_id`、`child_sessions`（按 `session_id` 排序）、`started_at`、`started_at_source`、`ended_at`、`status`、`visibility`、`gaps`（按 `domain` 和 `reason` 排序）与 `raw_path`；排除 `revision`、`content_sha256`、`metadata_sha256`、`records`、`contexts`、`tasks`、`summary`、`integrity`、`active_skills`、`skill_evidence`、`sync`、`updated_at`。
- **8 步** `VerificationProof` **纯函数校验器**（任一步失败返回 `422 verification_gate_failed`）：
  1. `proof_version === "1"` 且结构合法。
  2. 剔除 `proof_sha256` 后用 RFC 8785 JCS 重算并比对摘要。
  3. `benchmark_status === "published"`，且 `baseline`、`candidate` 与顶层的 `benchmark_content_sha256` 三者一致。
  4. 门禁达标：`score_strict` 要求 `delta.score > 0` 且 `regressions.length === 0`；`pareto` 要求 `pareto_improved === true` 且 `regressions.length === 0`；或 `gate_decision === "override_by_user"` 且 `override` 四字段齐全。
  5. 自动放行 `approved` 要求 `excluded_sessions === 0`、`messages` 与 `tool_calls` 全量 `available`（`available === sessions`）且所有用例 `runs_per_case >= 2`。
  6. `target`（`agent_id`、`source_id`、`harness_type`）与当前连接一致。
  7. `candidate_hashes` 与本次请求 `skills[]` 名称及重算摘要匹配，名称均在 `base_hashes` 中，且与两侧 `bundle_sha256` 配对。
  8. 重算并核对 `baseline.evaluation_id` 与 `candidate.evaluation_id`。
- **纯函数合并仲裁器**：实现 `revision < stored_revision`、`revision == stored_revision`、`revision > stored_revision`（含 `snapshot` 与 `delta` 分支）以及五域可见性过滤（`always-retained` 保留 `session_meta` 最小五字段和结构化 `event_msg`）。

### 3.2 物理隔离的 `rsi_*` 数据库表（`library/db`）

原生 `sessions`、`trace_files`、`trace_sessions`（`library/db/src/schema.ts`）是本地 Trace 文件的派生索引，不可与外部快照混存。按 `library/db/src/migrations/index.ts` 追加 `swapSafe: true` 命名迁移并同步更新 `schema.ts`：

- `rsi_sources`：连接注册表，记录 `source_id`、绑定的 `project_id` 与可选 `agent_id`、`harness_type`、`harness_version`、`access_level`、`connection_modes_json`、`capabilities_json`、`default_visibility_json`、adapter endpoint（双向可达时）与更新时间。
- `rsi_tokens`：仿照 `agent_api_keys`（`library/db/src/schema.ts:217-228`）仅存储 `token_hash`、前缀、绑定的 `source_id` / `project_id`、token 角色（`ingest` 或 `control`）、细粒度 `scopes_json`、创建人、过期或吊销时间。
- `rsi_sessions`：主键 `(source_id, session_id)`，记录 `stored_revision`、`sync_state`、`content_sha256`、`metadata_sha256`、`visibility_json`、`gaps_json`、`active_skills_json`、`skill_evidence_json`、父子关系与时间戳。
- `rsi_revisions`：唯一键 `(source_id, session_id, revision)`，存储 `content_sha256`、`metadata_sha256`、规范化快照（或内容寻址落盘引用）与写入时间，支持非 pin 历史默认 30 天 TTL 清理。
- `rsi_revision_pins`：记录 Benchmark 对 `(source_id, session_id, revision, content_sha256)` 的引用，清理命中已 pin 版本时返回 `409 revision_pinned`。

### 3.3 Server 路由模块与鉴权边界（`packages/server`）

仿照 `/api/amsp/v1`（`packages/server/src/amsp/module.ts` 与 `gate.ts`）建立独立模块 `RsiModule`，注册到 `packages/server/src/platform.ts` 的 `PlatformModule.children`：

- 公开协议路由组通过 `@Component` 贡献到 `HttpModule.routes`：
- 鉴权网关只认 `Authorization: Bearer <token>` 与 `application/json`，不接受 Cookie，不开通配 CORS。
  - `POST /api/rsi/v1/traces/push` 校验 `ingest` token 且 token 绑定的 `source_id` 必须匹配请求体 `source_id`。
  - 原生 Penguin Adapter 接口（若内置在同一 server 中）校验 `control` token 与对应 scope。
- 平台内部管理路由作为普通 `auth: "user"` 路由组挂在 `/api/projects/:projectId/rsi/...`，负责连接管理、token 签发与轮换、触发平台侧 `traces.pull` 回拉、列出已入库 `rsi_sessions`、发起 `skills.pull` / `skills.push` / `skills.rollback`。

### 3.4 Skill 原子写回、备份与回滚（`packages/core` + `library/http`）

- 尺寸与路径安全直接复用 `library/http/src/skill-import-limits.ts` 的上限常量（14 MB 解码总量、200 文件、单文件 5 MB、20 MB JSON 请求体、zip-slip 校验和 `skill_too_large` 错误码），并补齐 `PRFC-0028` 要求的 Unicode NFC 规范化、大小写或 NFC 碰撞拒绝、符号链接拒绝和 `0644` 原字节写入。
- 不能直接调用 `packages/core/src/state/agent-state.ts:574-603` 的 `replaceSkillDirectory`（它在替换前直接 `rm(dir)`，不留备份）。写回执行器需要五步链：
  1. 校验包格式、根 `SKILL.md` YAML `name` 与 `content_sha256`。
  2. 执行 8 步 `VerificationProof` 校验。
  3. 查 `(connection, agent_id, request_id, epoch)` 幂等记录（同 key 异 payload 报 `409 request_id_conflict`；磁盘摘要已等于候选摘要返回 `already_applied: true`）。
  4. 校验 `base_hashes` 乐观锁（新增 Skill 要求 `"absent"`，不匹配报 `409 skill_conflict_detected`）。
  5. 获取单 Skill 锁，写入同文件系统 staging 目录，原目录原子 `rename` 到备份目录，staging 原子 `rename` 到目标目录，写入 backup manifest（任一步异常将备份反向 `rename` 恢复）。
- `skills.rollback` 校验 `expected_current_hashes` 防止覆盖后续人工修改，原子恢复备份（若为新增 Skill 则删除目录），并递增 epoch 使旧 `request_id` 失效。

### 3.5 Benchmark 与 `@penguinharness/rsi-workbench` 对接

已核查 `packages/server/node_modules/@penguinharness/rsi-workbench/package.json` 的实际导出路径：

- `./format`（`dist/format/index.d.ts`）：导出 `BENCHMARK_MANIFEST`、`SCOREBOARD_FILE`、`parseBenchmarkManifest`、`parseScoreboard`、`writeBenchmarkManifest`。
- `./api`（`dist/api/index.d.ts`）：导出工作台路由契约类型（挂载在 `/api/projects/:projectId/agents/:agentId/workbenches/benchmark/api/...`）。
- `./prompts` 与 `./workbenches/*`：导出提示词与工作台产物。

当前 `BenchmarkEvaluation`（`dist/format/index.d.ts:122-141`）仅含 `score`、`cost`、`durationMs`、`cases`，尚未包含 `VerificationProof` 所需的 `tokens`、`data_coverage`、`bundle_sha256`、`benchmark_content_sha256`、`evaluation_id`。M3 联调需选择旁路存储 proof 工件或升级 `@penguinharness/rsi-workbench/format`。

## 4. 现有代码定位表

| 模块 | 路径 | 作用 |
|---|---|---|
| AMSP 记录类型 | `packages/amsp/src/records/types.ts` | `SessionSnapshot.records` 的类型定义 |
| 公开协议路由范本 | `packages/server/src/amsp/module.ts`, `packages/server/src/amsp/gate.ts` | `HttpModule.routes` 贡献方式与 Bearer gate 参考 |
| HTTP 主装配与全局守卫 | `packages/server/src/app.ts`, `packages/server/src/http/app.ts` | 全局 `bodyLimit`、`sameOriginWrites`、`jsonOnlyWrites` |
| 认证与 CSRF 中间件 | `packages/server/src/auth/middleware.ts`, `packages/server/src/auth/api-token.ts` | `bearerToken`、`sameOriginWrites`、`tokensEqual` |
| HTTP 错误处理 | `library/http/src/errors.ts` | 全站 `HttpError` 与 `handleError` |
| 平台模块树 | `packages/server/src/platform.ts` | `PlatformModule.children` 注册点 |
| SQLite Schema 与迁移 | `library/db/src/schema.ts`, `library/db/src/migrations/index.ts` | 新增 `rsi_*` 表与命名迁移入口 |
| Skill 限制与目录替换 | `library/http/src/skill-import-limits.ts`, `packages/core/src/state/agent-state.ts` | 14MB/200 文件限制与 staging 落盘参考 |
| Workbench 格式契约 | `packages/server/node_modules/@penguinharness/rsi-workbench/dist/format/index.d.ts` | `benchmark_config.toml` 与 `scoreboard.yaml` 解析 |

## 5. 实现前必避的 5 个坑点

1. `feat/rsi-api-landing` **的** `rsi-api-protocol.ts` **已与** `PRFC-0028` **漂移**。切勿直接照搬，须以 `PRFC-0028` 为准修正以下 5 处差异（并回写展示页）：
   - `RsiErrorPhase` 应为 `"discovery" | "pull_traces" | "push_traces" | "hook" | "skills" | "push" | "rollback" | "eval" | "internal"`，而非展示页的 `"common"`。
   - `ProofDataCoverage` 须包含 `sessions` 字段，供第 5 步校验 `available === sessions`。
   - `ProofMetrics` 须包含 `tokens: { input, output }`，否则 `evaluation_id` 哈希与标准测试向量不匹配。
   - `GapReason` 在 `unknown` 状态下须支持 `"unreported"` 与 `"source_error"`。
   - `SessionSnapshot` 与 `ChildRef` 须补齐 `harness_version`、`workspace`、`forked_from_id`、`started_at_source`、`source_id`、`relation`。
2. `/api/*` **全局** `bodyLimit` **与** `sameOriginWrites` **会提前拦截** `/api/rsi/v1`。`packages/server/src/app.ts:505-533` 和 `packages/server/src/http/app.ts:220-281` 的 `bodyLimit` 跟随管理员附件上限，可能小于 `traces.push`（16 MB）与 `skills.push`（20 MB）；`packages/server/src/auth/middleware.ts:183-224` 目前只为 `AMSP_PREFIX` 豁免了 Bearer 写入的 `sameOriginWrites`。需要像 `isAgentImport` 一样为 `/api/rsi/v1` 单独放宽体长上限并明确处理 origin 策略。
3. `HttpModule` **的** `adoptGroup` **和** `handleError` **与** `RsiErrorEnvelope` **不兼容**。`library/http/src/errors.ts:25-31, 95-106` 序列化输出 `{ error: { code, message, details? } }` 且 `details` 值限于 `string`，缺少 `phase`、`retryable`、`repair_hint`。`/api/rsi/v1` 子 Hono app 必须在内部中间件捕获所有异常并直接输出完整的 `RsiErrorEnvelope`，避免冒泡到顶层 `app.onError`。
4. **Windows 下目录** `rename` **锁与跨卷限制**。`rename(2)` 不能覆盖非空目录，Windows 下句柄占用或杀软扫描还会导致 `EPERM`/`EBUSY`。`skills.push` 与 `skills.rollback` 的 staging 目录、备份目录必须放在目标 `skills/` 同一父目录的隐藏文件夹下，且对同一 Skill 加串行锁。
5. **缺少 RFC 8785 JCS 依赖与 M0 AMCP 映射未锁定**。仓库目前没有 JCS 依赖包，需引入成熟库（如 `canonicalize`）或提供完整覆盖 RFC 8785 边界用例的零依赖实现。外部 AMCP 到 `AmspRecord` 映射在 `PRFC-0028` 中标注为 M0 阻塞项，M1 应先做与 AMCP 映射解耦的协议核心包和平台接收端。

## 6. 分阶段实施切分（M1 到 M3）

### M1：协议核心 + 隔离存储 + 平台接收端与鉴权

1. 新建共享协议包（类型定义、RFC 8785 JCS、6 种哈希公式、8 步 `VerificationProof` 校验、`revision` 三分支仲裁、五域可见性过滤），用 `PRFC-0028` 的 4 组测试向量写满单元测试。
2. 在 `library/db` 新增 `rsi_sources`、`rsi_tokens`、`rsi_sessions`、`rsi_revisions`、`rsi_revision_pins` 迁移与 Repository。
3. 在 `packages/server` 接入 `RsiModule`：实现 `POST /api/rsi/v1/traces/push`（含 `ingest` Bearer 鉴权、`RsiErrorEnvelope` 边界拦截、体长豁免、事务提交后 ack），以及项目级内部管理路由（连接、token 签发/轮换、查询已入库会话、进程内 `traces.pull` 导入复用同一合并逻辑）。
4. 补齐原生 Penguin Adapter 路由（`harness.info`、`traces.list`、`traces.pull`、`skills.pull`、`skills.push`、`skills.rollback`），验证五步 Skill 原子写回与回滚保护链。

### M2：外部 Harness Adapter（首轮 Codex CLI 0.172.0）

1. 实现来源机薄 Adapter 进程：本地持久队列（2 GB / 14 天上限与 `not_captured` gap）、单写者 `revision` 分配、`traces.push` 指数退避重试。
2. 实现 Codex CLI 适配器：优先 App Server JSON-RPC（`thread/read`、`thread/turns/list` 设 `itemsView: "full"` 与 `sortDirection: "asc"`），transcript 回退；19 种 `ThreadItem` 归一化与 `omitted_items` 诊断日志；`hooks.json` 备份安装、`/hooks` 信任态检测（`pending_trust`）与 `skills.*` 写回。
3. 跑通 `PRFC-0028` 定义的 6 个首轮验证场景（按 ID 拉取、App Server 通知流与 command Hook 信任流转、幂等/冲突/stale/gap/pin、缺失域与父子 token 去重、Skill 推回与回滚、计分板与 Proof 一致性）。

### M3：Benchmark 冻结 Pin、Proof 签发与 Workbench 联调

1. 在平台侧实现基于 `(source_id, session_id, revision, content_sha256)` 的 Benchmark 冻结与 `rsi_revision_pins` 管理。
2. 对接 `@penguinharness/rsi-workbench/format` 与优化闭环，从真实 `v0`/`v1` 评测结果生成并签发 `VerificationProof`。
3. 联动工作台「出题 + 评估」与「优化」视图：展示覆盖度不可比警告、六类确定性异常恢复动作，并在仅出站（`["push"]`）模式下隐藏主动拉取与写回操作。
