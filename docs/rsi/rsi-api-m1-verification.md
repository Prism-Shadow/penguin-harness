# RSI API (`/api/rsi/v1`) M1 实现范围、验证记录与后续待办

> **当前状态：本 PR（[#1985](https://github.com/Prism-Shadow/penguin-harness/pull/1985)）仅实现 PRFC-0028 的 M1 基础运行时。**
> M2（外部 Harness 独立 Adapter 与 Hook/Eval 生命周期）及 M3（RSI Workbench UI 联调、自动 Benchmark 冻结与 Proof 签发）**均尚未实现**，将作为后续 PR 推进。

本文件 2026-12-01 从 gitignored 的 `design/` 移到 `docs/rsi/`，随 `feat/rsi-api` 分支推送到 fork 供协作方查阅，因此会出现在 PR #1985 的 diff 里。

---

## 1. M1 已实现内容（当前 PR #1985 范围）

### 1.1 共享协议包 `@prismshadow/rsi-protocol`（`packages/rsi-protocol`，`private: true`）

- PRFC-0028 `snake_case` 全量协议类型定义，直接复用 `@prismshadow/amsp` 的 `AmspRecord`。
- 零依赖 RFC 8785（JCS）规范化序列化器与 6 个域分离 SHA-256 哈希函数（与 PRFC-0028 标准测试向量逐字节一致）。
- 8 步确定性 `VerificationProof` 校验器（`score_strict` / `pareto` / `override_by_user`、覆盖度、`runs_per_case >= 2`、双侧 `evaluation_id` 重算）。
- 五域四态可见性过滤器（含 `always-retained` 最小字段保留）、`SkillBundle` 格式与路径安全校验器（NFC、大小写碰撞、符号链接与 14 MB / 200 文件上限）、三分支 `revision` 合并仲裁器及 `RsiError` 错误信封映射。

### 1.2 隔离存储与领域库（`library/db` + `library/rsi`）

- `library/db` 新增 `2026-11-30-rsi-tables`（`swapSafe: true`）迁移并同步 `schema.ts`，物理隔离新增 8 张 `rsi_*` 表：`rsi_sources`、`rsi_tokens`、`rsi_sessions`、`rsi_revisions`、`rsi_revision_pins`、`rsi_skill_epochs`、`rsi_skill_push_receipts`、`rsi_skill_backups`。
- 新增 `@prismshadow/penguin-library-rsi`（`RsiStore`、`RsiRepo`、`RsiBlobStore`），快照归一化记录内容寻址落盘至 `<dataRoot>/rsi/blobs/<content_sha256>.json`，SQLite 仅存轻量索引与 pin 外键。

### 1.3 Server 接收端与项目管理路由（`packages/server/src/rsi/`）

- 注册 `RsiModule`，挂载公开协议路由 `/api/rsi/v1`（`auth: "none"`、`origin: "own"`、仅认 Bearer、无通配 CORS、16 MB `/traces/push` 与 20 MB `/skills/push` 体长豁免、统一 `RsiErrorEnvelope` 边界拦截）。
- 实现平台接收端 `POST /api/rsi/v1/traces/push`（`ingest` token 绑定 `source_id`、事务提交后 ack、幂等重复/增量/冲突/gap/stale 完整语义）。
- 实现项目内部管理路由 `/api/projects/:projectId/rsi/*`（源注册与更新、token 签发与吊销、已入库会话与修订查询、pin/unpin 与带 pin 保护的清理、进程内快照导入）。
- 在 `ProjectService.destroyProject` 中接入 `RsiStore.deleteByProject` 与无引用 blob 清理级联。

### 1.4 原生 Penguin Adapter 接口与原子 Skill 写回（7/11 标准接口）

在 `/api/rsi/v1` 下已实现并验证的原生接口：

| 标准方法 | HTTP 路由 | 状态 |
|---|---|---|
| `harness.info` | `GET /api/rsi/v1/info` | 已实现（M1） |
| `traces.list` | `POST /api/rsi/v1/traces/list` | 已实现（M1） |
| `traces.pull` | `POST /api/rsi/v1/traces/pull` | 已实现（M1，支持按存储修订单调递增 `revision`） |
| `traces.push` | `POST /api/rsi/v1/traces/push` | 已实现（M1，平台接收端） |
| `skills.pull` | `POST /api/rsi/v1/skills/pull` | 已实现（M1） |
| `skills.push` | `POST /api/rsi/v1/skills/push` | 已实现（M1，五步同盘 staging + 备份原子替换 + 幂等回执） |
| `skills.rollback` | `POST /api/rsi/v1/skills/rollback` | 已实现（M1，乐观锁校验 + 原子恢复 + epoch 递增作废旧 `request_id`） |

### 1.5 端到端闭环验证工具

- 新增可重复执行的 `packages/server/scripts/verify-rsi-codex-loop.ts`，用隔离临时 `CODEX_HOME` 与真实 `codex-cli 0.172.0` 跑通 6 阶段完整闭环（连接发现、真实 trace 推送与仲裁、Benchmark 冻结与 pin、隔离评测生成 `VerificationProof`、门禁拦截 + 原子写回 + 线上复跑提分、原子回滚与 epoch 失效）。

---

## 2. 尚未实现的内容（接下来待做：M2 / M3 及后续项）

以下能力**不在本 M1 PR 中**，需在后续迭代补齐：

### 2.1 尚未实现的 4 个 PRFC-0028 标准接口

| 标准方法 | HTTP 路由 | 规划阶段 | 说明 |
|---|---|---|---|
| `hooks.install` | `POST /api/rsi/v1/hooks` | M2 | 外部源机 Hook 安装（备份原 `hooks.json`、保留用户已有 Hook） |
| `hooks.status` | `GET /api/rsi/v1/hooks/status` | M2 | Hook 启用与信任态（`pending_trust` / `active`）探测 |
| `hooks.uninstall` | `DELETE /api/rsi/v1/hooks/:hook_id` | M2 | 精确卸载已注册 Hook |
| `eval.run` | `POST /api/rsi/v1/eval/run` | M2 | 来源机侧隔离沙箱评测执行接口（M1 验证脚本中为实验内联调用） |

### 2.2 M2：外部 Harness 独立 Adapter 与采集链路

- **独立来源机薄 Adapter 进程**：尚未拆出可部署在外部机器上的 Adapter 守护进程/CLI（当前仅在 `packages/server` 内提供原生 Penguin Adapter，以及用于验真的独立脚本）。
- **来源侧持久化本地队列与退避重试**：2 GB / 14 天上限、满额停采并写入 `not_captured` gap、单写者 `revision` 持久状态与指数退避推送器尚未实现。
- **Codex CLI 生产级适配器**：基于 `codex app-server` JSON-RPC（`thread/read`、`thread/turns/list` `itemsView: "full"`）与 transcript 回退的正式适配、`hooks.json` 备份安装与 `/hooks` 信任态检测、完整 19 种 `ThreadItem` 归一化与 `omitted_items` 诊断日志尚未实现。
- **其他外部 Harness 适配器与 M0 AMCP 完整映射**：Claude Code / OpenCode 适配器，以及外部 AMCP 到 `AmspRecord` 的完整规范化映射表尚未实现。

### 2.3 M3：RSI Workbench 联调、自动出题评估与前端 UI

- **平台出站 Adapter 客户端**：管理路由目前仅支持进程内导入与本地数据查询，平台主动通过 HTTP 调远端外部 Adapter（`info` / `traces.pull` / `skills.pull` / `skills.push` / `skills.rollback` / `eval.run`）的出站客户端与定时回拉调度尚未实现。
- **Benchmark 自动冻结与 `VerificationProof` 签发链路**：`@penguinharness/rsi-workbench/format` 当前的 `BenchmarkEvaluation` 尚缺 `tokens`、`data_coverage`、`bundle_sha256`、`benchmark_content_sha256`、`evaluation_id` 字段；升级 format 或旁路存储 Proof 工件并自动完成 `rsi_revision_pins` 绑定尚未接入。
- **Web / Workbench 前端 UI**：连接与 token 管理页、已入库外部会话浏览器、覆盖度不可比警告展示、六类确定性异常的一键恢复引导，以及仅出站（`["push"]`）模式下自动隐藏主动拉取/写回入口均尚未实现。
- **非 Pin 修订 30 天 TTL 自动清理任务**：数据库表与按条件清理 API 已就绪，但后台定时 GC 调度尚未挂接。

### 2.4 跨包收尾与发包

- 回写同步 `packages/landing/src/lib/rsi-api-protocol.ts`（消除早期展示页与 PRFC-0028 之间的 5 处字段漂移，或直接复用 `@prismshadow/rsi-protocol`）。
- 决定 `@prismshadow/rsi-protocol` 首次公开发布 npm 的时机（当前为 `private: true`，随 `packages/server` 通过 `tsup` `noExternal` 内联打包）。

### 2.5 M1 硬化后续（本轮已识别的已知边界）

- **rollback 的崩溃窗口**：当前版本在账本写入前保留全部副本，可捕获的失败会完整补偿；但进程在磁盘交换完成、`recordSkillRollback` 提交前被 kill 时，磁盘是旧版本而 `restored_at`/epoch 未变，API 无法重试修复。后续需要持久化 intent 记录 + 启动对账（按磁盘哈希决定完成或放弃）。
- **多进程写入者假设**：blob 删除与 push 提交共享的是进程内、按 data root + digest 键控的队列；当前假设 server 是 `rsi_*` 表与 blob 的唯一写者。若 CLI 或其他进程开始写这两者，需要改为数据库层面的协调（引用计数/预留表或带宽限期的 GC）。

---

## 3. 当前 M1 提交栈（分支 `feat/rsi-api`，PR [#1985](https://github.com/Prism-Shadow/penguin-harness/pull/1985)）

| 提交 | 内容 |
|---|---|
| `2122fd101` | `feat(rsi): add shared @prismshadow/rsi-protocol package` |
| `c6c023c29` | `feat(rsi): add isolated rsi_* SQLite tables and @prismshadow/penguin-library-rsi store` |
| `a5791f356` | `feat(rsi): wire RsiModule traces.push receiver and project admin routes` |
| `d6d5d8cff` | `feat(rsi): add native Penguin Adapter routes and atomic Skill writeback` |
| `1582c1c5d` | `feat(rsi): add real Codex CLI 0.172.0 end-to-end RSI loop verification script` |
| `a59efbf91` | `feat(rsi): wire project deletion cascade and monotonic native trace revisions` |
| `8c18e7f20` | `docs(changelog): add bilingual M1 RSI API changelog entry` |
| `d5a2fe77a` | `docs(changelog): link PR #1985 in M1 RSI API changelog` |

---

## 4. 自动化测试与静态检查结果（实测）

| 检查命令 | 结果 |
|---|---|
| `pnpm --filter @prismshadow/rsi-protocol build && typecheck && test` | 5 文件，252 测试通过（`baseline.evaluation_id`、`candidate.evaluation_id`、`proof_sha256` 逐字节匹配 PRFC-0028 标准向量） |
| `pnpm --filter @prismshadow/penguin-library-db build && typecheck && test` | 6 文件，82 测试通过（`2026-11-30-rsi-tables` `up`/`down`/幂等重跑/schema 对齐/pin 外键阻止删除） |
| `pnpm --filter @prismshadow/penguin-library-rsi build && typecheck && test` | 2 文件，30 测试通过（原子 `commitRevision`、`revision_pinned`、CAS 落盘读写与篡改检测） |
| `pnpm --filter @prismshadow/penguin-server gen:ifaces && typecheck && build` | 通过（310 接口清单） |
| `pnpm --filter @prismshadow/penguin-server exec vitest run test/rsi-ingest.test.ts test/rsi-native-adapter.test.ts test/amsp-routes.test.ts test/authz.test.ts test/me-drafts.test.ts test/errors.test.ts test/plugin-modules.test.ts` | 7 文件，213 测试通过（含项目删除级联与单调 `traces.pull` 版本回归测试） |
| `pnpm --filter @prismshadow/penguin-cli exec vitest run test/tsup-target.test.ts` | 4 测试通过 |
| `pnpm lint` (`oxlint`) / `prettier --check`（分支全量变更文件）/ `git diff --check` | 全部退出码 `0` |

---

## 5. 真实 Codex CLI `0.172.0` 六阶段端到端闭环实测

- 复跑命令：`pnpm --filter @prismshadow/penguin-server exec tsx scripts/verify-rsi-codex-loop.ts`
- 运行环境：Windows（win32），`codex-cli 0.172.0`，模型 `gpt-6.2-sol`，隔离临时 `CODEX_HOME` + 临时工作区 + 临时 PenguinHarness `dataRoot`，真实回环 TCP HTTP（L2 Codex Adapter + L3 PenguinHarness Server）
- 总耗时：`79,153 ms`，退出码：`0`（完整评论已附在 [#1985 comment](https://github.com/Prism-Shadow/penguin-harness/pull/1985#issuecomment-7274700214)）

| 阶段 | 耗时 | 关键观测与断言 |
|---|---|---|
| Stage 1 连接注册与能力发现 | `324 ms` | 注册 `codex-cli-exp`，签发 `ingest`/`control` token；`control` 调 `GET /api/rsi/v1/info` 返回 `200`，`ingest` 返回 `403 permission_denied`，无 `Access-Control-Allow-Origin` |
| Stage 2 真实 `v0` 运行与 `traces.push` 仲裁 | `24,228 ms` | 会话 `01a22bbd-4f57-7980-8d94-236156c55052`，14 条归一化 `AmspRecord`（`54,884` 输入 / `271` 输出 token）；`rev 1` 快照 `stored`、重发 `duplicate`、`rev 2` 增量 `stored`、`base_revision: 99` 得 `409 revision_gap`、`strict: true` 旧版本得 `409 snapshot_stale`、CAS blob 读回一致 |
| Stage 3 Benchmark 冻结与 Pin 防删 | `8 ms` | 2 用例目录 `benchmark_sha256` `1dc494006e876dc9d881c0a37f8a6eae47e05c21d068dd44c19bdc1b095e32b0`；pin `rev 1` 后 `DELETE` 返回 `409 revision_pinned` |
| Stage 4 `skills.pull` 与隔离 `v0`/`v1` 评测 | `33,889 ms` | 拉取 `review-helper` `v0`（`c6ff5d4db543728b87dd85f9e65205dd192c3eddef2db0a22e8e0822a5a4847e`）；`runs_per_case = 2`（每侧 4 次真机运行）：`v0` 得分 `0`（`[0, 0]` / `[0, 0]`，`232,526` in / `1,228` out，累计 `122,782 ms`），`v1`（`456a1a45e08c9e774bc28ad92e68f48843decee599c166dcdcb5f16eb19441af`）得分 `100`（`[100, 100]` / `[100, 100]`，`264,313` in / `1,548` out，累计 `131,794 ms`）；线下评测期间线上 `CODEX_HOME` 哈希未变 |
| Stage 5 门禁拦截、原子写回与线上复跑 | `20,028 ms` | 篡改 `proof_sha256` 触发 `422` 第 2 步，`runs_per_case: 1` 触发 `422` 第 5 步，旧 `base_hashes` 触发 `409 skill_conflict_detected`（磁盘均未变）；合法推送返回 `200` `bak_46e66abb18b48bcc075a777f`，重放得 `already_applied`，同 `request_id` 异 `rollout_stage` 得 `409 request_id_conflict`；写回后线上实跑 `CASE-01`（会话 `01a22bbe-316c-7ee1-a81c-a129d1f422fa`，`20,006 ms`，`73,722` in / `369` out）得分由 `0` 提升至 `100` |
| Stage 6 原子回滚与 Epoch 失效 | `16 ms` | 错误 `expected_current_hashes` 返回 `409 skill_conflict_detected`；合法回滚逐字节恢复 `v0`，重放得 `already_restored`；epoch 递增后复用 `exp-req-1` 做 `dry_run` 成功放行 |
