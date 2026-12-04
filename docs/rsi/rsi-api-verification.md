# RSI API v1 实现范围与验证记录（M1 + M2）

> 状态（2026-12-03）：PR [#1985](https://github.com/Prism-Shadow/penguin-harness/pull/1985) 在独立进程架构上交付 PRFC-0028 的 M1 运行时、M2 的 Codex / Hook / Eval 生命周期，以及 M3 后端控制面与独立 App Center 工作台插件 `@penguinharness/rsi-experiment-workbench`（`plugins/rsi-experiment-workbench/`）。PR-H1（`WorkbenchRequest.caller`）仍保持独立上游 PR，不改动 Penguin 核心包。
>
> 架构、进程边界与存储设计见 [rsi-api-standalone-design.md](rsi-api-standalone-design.md)。

## 1. 交付范围

### 1.1 `@prismshadow/rsi-protocol`（`packages/rsi-protocol`）

- PRFC-0028 `snake_case` wire 类型、零依赖 RFC 8785 JCS 与 6 个域分离 SHA-256。
- 8 步确定性 `VerificationProof` 校验器：版本与结构、整块摘要与 Ed25519 签名、Benchmark 锁定、门禁与 `delta.score` 一致性、覆盖度与对称性、目标匹配、资产对齐、`evaluation_id` 重算。
- 五域四态可见性过滤器（`available` 域不残留旧 gap）、`SkillBundle` 格式与路径校验（NFC、大小写碰撞、Windows 设备名、14 MB / 200 文件上限）、`traces.push` 三分支 revision 仲裁、`RsiError` 信封。
- Hook 与 eval 的请求校验：单数 `event` + `local_buffer`；workspace 路径拒绝 `skills` 路径段、Windows 设备名与越界编码，候选 Skill 走真实 bundle 校验。

### 1.2 `@prismshadow/rsi-server`（L3，`packages/rsi-server`）

- 独立进程（默认 `127.0.0.1:7373`）、单实例锁、持久化 admin token、自有 `rsi.db` 与内容寻址 `blobs/`。
- `POST /v1/traces/push` 的 Bearer ingest 鉴权、revision 仲裁与 blob 先行落盘；`/admin/v1/*` 的 source/token/session/revision/pin/audit 管理。
- `/console/v1/*`：Benchmark 导入（16 MiB 上限）、四阶段实验编排与 SSE、ETag 预览、Ed25519 `VerificationProof` 签发与门禁、Skill 部署/回滚、push-only 的 proof-bundle 导出。
- 生产路径不内置假实验驱动：未注入 `experimentDrivers` 时在创建 run 之前返回 `501 unsupported_capability`，不会生成评测或签发证明。
- 同一实验的 stage run 与 next round 串行化（冲突返回 `409 experiment_run_in_progress`）；启动时把遗留 `queued`/`running` run 标记为 `server_restarted` 失败；`runs_per_case` 限制为 2..50；`RunEventBus` 只保留最近 256 个已终结 run。
- 平台指纹与实验表：`rsi_sources`、`rsi_tokens`、`rsi_sessions`、`rsi_revisions`、`rsi_revision_pins`、`rsi_audit_log`、`rsi_experiments`、`rsi_experiment_runs`。

### 1.3 `@prismshadow/rsi-adapter`（L2，`packages/rsi-adapter`）

- 独立进程（默认 `127.0.0.1:7374`）、单实例锁、`state.db` 中的 Skill 账本、离线队列、Hook ledger 与 eval jobs；`penguin` 与 `codex` 两个驱动。
- Skill 写回：staging + 备份 + 原子 rename；push 与 rollback 都先写持久化 intent，启动或下一次操作前对账；push 在 rename 前落 intent，崩溃后同 `request_id` 重试返回原 `backup_id` 的幂等响应。
- Codex 生命周期：`hooks.json` 备份安装/精确卸载、信任态与 hash 比对、hook shim + spool、19 类 `ThreadItem` 归一化。
- `eval.run`：同步执行或 `async` 持久 job；异步任务上限 2 个并发 + 32 个排队，超限返回 `503 source_unavailable`；重启把未完成 job 标记失败。
- HTTP 资源边界：请求体默认 2 MiB、`skills.push` 20 MiB、`eval.run` 32 MiB；一次性 CLI 写命令与 `serve` 共用 state 目录锁。

### 1.4 `/rsi-api` 展示页

- `packages/landing` 的契约浏览器与 `@prismshadow/rsi-protocol` 全量对齐：`HookEventName`（Stop / SessionEnd）、`HookInstallRequest/Response`、`HookStatus[]`、`HookUninstallResponse`、`traces.list` / `traces.pull` / `traces.push`（含 delta 变体）、`SkillsPullResponse` / `SkillsPushResponse`（`SkillDiff`）/ `SkillsRollbackResponse`、带可选 Ed25519 `signature` 的 `VerificationProof`、`EvalRunRequest`（`SkillBundle[]`）与 `EvalRunResult`（artifacts / candidate_hashes / 异步 202）。
- `test/rsi-api-demo.test.ts` 直接把示例交给真实协议校验：`validateHookInstallRequest`、8 步 `verifyVerificationProof`、`validateAndDecodeSkillBundle` 与 `validateEvalRunRequest`，并断言 `hooks.uninstall`、`skills.push`、`skills.rollback`、`traces.*` 的请求/响应形状，防止后续再次漂移。

## 2. 验证

| 检查 | 结果 |
| --- | --- |
| `pnpm --filter @prismshadow/rsi-protocol test` | 8 文件，316 测试通过 |
| `pnpm --filter @prismshadow/rsi-server test` | 12 文件，64 测试通过 |
| `pnpm --filter @prismshadow/rsi-adapter test` | 17 文件通过 + 1 个真机用例跳过；148 通过 + 1 跳过 |
| `pnpm --filter @prismshadow/penguin-landing test` | 24 文件，266 测试通过 |
| `pnpm --filter @prismshadow/penguin-ui test` | 213 文件，1832 测试通过 |
| `pnpm --filter @penguinharness/rsi-experiment-workbench test` | 1 文件，5 测试通过 |
| `pnpm typecheck` | 全工作区 `tsc --noEmit` 通过 |
| `pnpm format:check` | Prettier 全仓通过 |
| `git diff upstream/main...HEAD -- packages/server library/ packages/core packages/web packages/cli` | 空 |

## 3. 已知边界

- 两次 push rename 之间崩溃时，对账会从 `.rsi-staging/<backupId>/<name>` 与 `__displaced__/<name>` 的副本自动完成或撤销交换；仅当目标目录存在未知内容、或所需副本缺失/摘要不符时报告 `conflict` 并保留字节等待人工确认。
- `RunEventBus` 的历史保留在内存中并按已终结 run 计数；活跃 run 的事件不淘汰，进程重启后由数据库中的 run events 重放。
- 一次性 CLI 写命令在 `serve` 持有 state 目录锁时会拒绝执行（`already running`），这是有意的跨进程协调。
- 展示页的字段表是协议类型的精选子集；所有列出的示例形状均由上述真实校验器或形状断言覆盖。

## 4. M3 进展（2026-12-03）

> 本节记录 `feat/rsi-api-m3` 上已完成的企业级修复，不代表 M3 全部完成。

已完成：

- `GET /console/v1/session` 的 `features.experiment_stages` 由实际注入的驱动推导；`serve --experiment-drivers <module>`（或 `RSI_EXPERIMENT_DRIVERS_MODULE`）支持受信驱动加载，模块缺失/导出非法在监听前失败，未配置仍返回 501。
- Benchmark 冻结：被实验引用的题库拒绝同 id 重导入；stage、deploy 与 proof-bundle 导出比较内容哈希，漂移返回 409；导入校验路径、content、encoding、base64 与文件数量。
- split 按实验快照存储并在启动时 backfill 旧实验；两侧非空且最多差 1 个 case；Stage 1 开始即持久化 `split_locked`；split/deploy 纳入实验锁与 active-run 互斥。
- Proof 门禁校验每 case 实际 runs、逐域覆盖对称、runtime 完整与重复 case id；overview ETag 现场计算。
- 重启恢复关闭 run、实验与活动阶段并追加 `run.failed`；deploy/override/rollback 的拒绝与失败分支写审计，override 记录理由与已确认回归。
- L2 adapter 守护进程运行 capture→delivery 循环；source health 并行探测 `/v1/info` 与 `skills.pull`；console JSON 写端点限制 2 MiB。
- Windows 密钥/master key/admin token 使用当前用户 ACL；eval 能力要求镜像存在并映射 Linux uid；case detail 返回初始工作区内容；serve CLI 与真实 L2→L3 投递有进程级测试。
- 隔离 eval cell 抽为 `@prismshadow/rsi-eval-cell`，adapter 保留原有再导出；参考实验驱动接入 OpenAI-compatible 模型端点（`RSI_EXPERIMENT_MODEL_*`），实现 `evaluateSide`、`diagnoseDefects`、`proposeCandidate`。
- `platform_mirror` 在 L3 主机复用共享 cell 的 Docker 隔离执行，按 case/run 评分；缺 Docker、eval 镜像或 Codex `auth.json` 时返回 501；启动时清扫崩溃遗留的 cell。
- 运行后工作区文件 diff：`@prismshadow/rsi-eval-cell` 在清理临时工作区前采集有界变更快照（单文件 64 KiB、总计 512 KiB，超限标 `truncated: true`）并附带在 `EvalRunResult.workspace_diff`；`GET /console/v1/benchmarks/:id/cases/:caseId` 在传入 `exp_id`（及可选 `round`、`split`、`side`、`run_index`）时返回对应实验运行的 `workspace_diff`，不改变 Benchmark 内容哈希。
- 六场景验收脚本 `packages/rsi-adapter/scripts/verify-codex-loop.ts` 已全部可执行并补齐自动化测试；真实 `rsi-server` + `rsi-adapter`（Codex 驱动 + Ed25519 签发/验签）+ 真机 `codex-cli 0.173.0` + 真机 Docker `rsi-codex-cell:0.173.0` 实测 6/6 全绿。
- 真机 Docker 实测发现并修复 3 个真实环境问题：
  1. `dockerEvalCommand` 补齐 `docker run -i`，否则容器不接收 stdin，真实 `codex exec ... -` 立即报 `No prompt provided via stdin.` 退出。
  2. `dockerEvalCommand` 改用 `--sandbox danger-full-access`，由外层加固容器（`--read-only`、`--cap-drop=ALL`、`--security-opt=no-new-privileges`、`--pids-limit=192`、`--memory=1536m`、`--cpus=2`、`--user 65532:65532` 与隔离挂载）承担沙盒边界，避免 Codex 0.173.0 在无特权容器内嵌套 `bwrap` 失败导致工作区不可写。
  3. `packages/rsi-server/test/e2e-real.test.ts` 的注册能力设为 `eval: { run: true }`，使安装并启动了 Docker 镜像的真机（adapter 汇报 `eval.run: true`）与无 Docker CI（adapter 汇报 `eval.run: false`，允许收窄）均通过 `capabilitiesWiden` 校验。

### 4.1 真机 Codex + Docker 实测签收（2026-12-03）

环境：Windows 11 + Docker Desktop 29.8.2（WSL 2 `Ubuntu-24.04`）、`rsi-codex-cell:0.173.0`（`docker build --build-arg CODEX_VERSION=0.173.0`）、本机 `codex-cli 0.173.0`、隔离临时 `CODEX_HOME`（仅复制 `auth.json`，不改动 `~/.codex`）。

| 验证项 | 结果 | 关键证据 |
| --- | --- | --- |
| 容器镜像冒烟 | 通过 | `docker run --rm --pull=never --read-only --cap-drop=ALL --security-opt=no-new-privileges --user 65532:65532 rsi-codex-cell:0.173.0 /usr/local/bin/codex --version` 输出 `codex-cli 0.173.0` |
| 真机 `codex app-server` | 通过 | `RSI_CODEX_REAL=1 pnpm --filter @prismshadow/rsi-adapter test -- test/codex-real.test.ts` 1/1 通过 |
| `verify-codex-loop` 六场景 | 6/6 通过 | `codex: "codex-cli 0.173.0"`, `docker: true`, `authenticated: true`; S1 `200/200 digests equal: true`（真实会话 `01a23b3b-3748-7992-b026-bd7941969ec7`）; S2 hooks 200; S3 `stored/duplicate/stale_ignored` + pin 阻断 409 + unpin; S4 五域与 L3 `child_sessions` 读回一致; S5 未签 422 拒收 + Ed25519 签发写回与逐字节回滚; S6 真实 Docker `eval.run` job `c9177dbc-c486-4a69-b986-8f0d2a1aec2b` 完成 |
| L3 `platform_mirror` 真机 Docker + `workspace_diff` | 通过 | push-only `gray_box` source 运行 `diagnose_eval`（`runs_per_case: 2`），两次独立容器分别产出真实线程 `01a23b42-125b-74a1-b91b-1ffc13411096` 与 `01a23b42-630d-7af2-a242-9e89de8825f5`；`GET /console/v1/benchmarks/bench-mirror-real/cases/CASE-001-out?exp_id=...&run_index=0|1` 返回 `changed_paths: ["out.txt"]` 与完整 UTF-8 内容 `hello-mirror-1` |
| 隔离与清理检查 | 通过 | 每次运行后 cell 目录仅留 `archive/`（`work/`、`home/`、`tmp/` 与 `auth.json` 副本均已清除）；`docker ps -a --filter ancestor=rsi-codex-cell:0.173.0` 为空 |
| 全量单测与类型检查 | 通过 | `rsi-protocol` 316 + `rsi-eval-cell` 19 + `rsi-server` 114 + `rsi-adapter` 151（含 `RSI_CODEX_REAL=1`），共 600/600 通过、0 跳过；四包 `typecheck` 通过 |

### 4.2 RSI 实验工作台插件（`plugins/rsi-experiment-workbench/`）

- 已将 [penguin-harness-apps#48](https://github.com/Prism-Shadow/penguin-harness-apps/pull/48) 融入独立插件包 `@penguinharness/rsi-experiment-workbench`（`workbenches/rsi-experiment`），不修改 `packages/server` 内置依赖，保持核心零侵入。
- 后端桥接层通过 `stateDir/l3-config.json`（`0600`）或环境变量持久化 `{ l3_url, console_token }`，未配置 `503` fail closed、非环回地址强制 `https://`、不转发浏览器 Cookie 并支持 `WorkbenchResponse.stream` SSE 透传；前端复用宿主 `--ui-*` / `--wb-*` 主题令牌适配深浅双模式。
- 已完成实机联调：L3 `rsi-server`（`127.0.0.1:7373`）+ L2 Codex `rsi-adapter`（`127.0.0.1:7374`，连接本机 `~/.codex`）+ 隔离 Penguin 服务（`7370`）+ Vite 前端（`7366`），通过 `POST /api/projects/:p/agents/:a/workbenches/archive` 真实编译加载（`error: null`），并完成 Source 健康检查、本机 Skill 枚举及 4 题示例 Benchmark（`bench-codex-skill-demo`）导入与深浅主题浏览器截图验收。

仍需独立跟进：

- PR-H1（`WorkbenchRequest.caller`）仍为独立可选上游 PR，基于 `upstream/main` 单独提交以维持本分支对主仓零改动。
