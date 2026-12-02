# RSI API 开发进度

> 最后更新：2026-12-02（M2-PR3 hooks/shim/spool 落地；真机基线改为 codex-cli 0.173.0，npm 最新发布版，0.172.0 金样 fixture 保留）。改这张表的人顺手改这一行。

这份文件只记状态和分工，不重复设计细节；细节看同目录下的计划、规范与验证文档。

## 为什么计划文档在实现仓里

这些文档原先放在 gitignored 的 `design/`，只有本机能看；设计仓 `penguin-harness-design` 用当前 token 访问返回 404（私有或已迁移），协作方拿不到。为了让协作方 clone 下来就能读，搬到 `docs/rsi/`，和实现一起放在 `feat/rsi-api` 分支上，随评审一并推进，需要时单独说明。

## 里程碑

| 里程碑 | 范围 | 载体 | 状态（2026-12-02） |
| --- | --- | --- | --- |
| M0 | PRFC-0028 规范定稿（独立进程 + `/v1` + 对称 L2 + Ed25519 `VerificationProof` 签名） | `rfcs/PRFC-0028-rsi-api.md` 与 `.zh.md`，分支 `docs/prfc-0028-rsi-api` | PR [#1978](https://github.com/Prism-Shadow/penguin-harness/pull/1978) OPEN；待补入 Ed25519 签名校验步骤与 M0 外部 AMCP 样例映射后评审 |
| M1 | `packages/rsi-protocol`、独立 L3 `packages/rsi-server`（`:7373`）、独立 L2 `packages/rsi-adapter`（`:7374` + Penguin 驱动） | 分支 `feat/rsi-api`（`c092c6a1f` 等，设计见 `rsi-api-standalone-design.md`） | **已落地**：`packages/server`、`library/db`、`library/project` 相对 `upstream/main` 零侵入；Ed25519 签发/验签、`skills.rollback` intent 对账与 `trusted_proof_keys` 门禁已补齐（281 项协议测试全绿），待拆为 `PR-R1/R2/R3` 提交评审 |
| M1 展示页 | `/rsi-api` 协议展示页 | 分支 `feat/rsi-api-landing` | PR [#1979](https://github.com/Prism-Shadow/penguin-harness/pull/1979) OPEN；`95baec322` 已同步 `/v1` 与 `:7373`/`:7374`，待对齐协议字段后评审合并 |
| M2 | Codex CLI `0.173.0` 驱动（并入 `packages/rsi-adapter`，吸收 `universal-evolution-protocol#3`） | `packages/rsi-adapter`（队列 + app-server + hooks + Docker `eval.run` + 异步 job） | **M2-PR1–PR4 代码已落地**：持久队列、rollout 增量游标、capture/deliver、app-server 读取与 19 类 ThreadItem 归一化；hooks 三操作 + `shim → spool → 入库` + CLI；隔离 eval cell（Docker 后端、超时清树、artifact 回执）、异步 job（`202 + job_id`）、codex 驱动与 `serve` 装配（135 项包测试全绿，真机 codex-cli 0.173.0 完成 install/serve/eval 501 冒烟）。**6 场景真机签收被环境阻塞**：本机 Docker 守护进程未运行、WSL 启动失败，`scripts/verify-codex-loop.ts` 已可复现逐场景 skip 原因 |
| M3 | L3 企业控制底座（HTTPS/SSRF/加密凭据/作用域 `console` token/GC/Ed25519 Proof）+ 四阶段实验编排（`/console/v1/*` + SSE）+ 独立工作台插件（`penguin-harness-apps#48` 演进） | `packages/rsi-server` + `penguin-harness-apps`（`plugins/rsi-experiment-workbench`）+ 可选主仓小 PR `PR-H1` | **M3-PR1/M3-PR2 已落地**：AdapterClient HTTPS/SSRF、AES-256-GCM 凭据、作用域 `console` token、审计与 TTL GC、Ed25519 Proof 签发、官方 Benchmark + `.rsi/` sidecar、四阶段编排与 SSE（52 项包测试全绿）；M3-PR3 待 `#48` 演进，`PR-H1` 未做 |

M0 里有一项不是任务、是缺输入：PRFC-0028 把外部 AMCP 样例到 `AmspRecord` 的映射标为 M0 阻塞输入，仓库内没有样例，所以在拿到样例前 M2 的 AMCP 部分无法收口（见 PRFC-0028 第 359 行附近的未决项）。

## 当前卡点

1. **上游没有写权限。** fork 对 `Prism-Shadow/penguin-harness` 只有 pull，规范/展示页/运行时 PR 的合并都只能等上游审核。
2. **PR 栈拆包。** M1 独立进程重构与签名/对账加固已在 `feat/rsi-api` 工作区落地并恢复主仓零改动，待按 `PR-R1`（`rsi-protocol` + Ed25519）、`PR-R2`（`rsi-server`）、`PR-R3`（`rsi-adapter` + 备份目录迁至 `<stateDir>` + rollback 对账）拆分推送，避免超大单 PR 阻塞评审。
3. **M2/M3 剩余执行项。** M2-PR1–PR4 与 M3-PR1/PR2 代码已落地；M2 剩余为真机 6 场景签收（需可用 Docker 与 provider 凭据，当前环境阻塞）与 spool 唤醒 capture（M2 非阻塞项）；M3-PR3 待将 `penguin-harness-apps#48` 改造为直连 L3 `/console/v1/*`。
4. **AMCP 样例没有来源。** 见上节，M2 的 AMCP 映射等外部输入。

## 文档索引

| 文件 | 内容 |
| --- | --- |
| `rsi-api-standalone-design.md` | **M1 已落地架构设计**：独立 L3 `packages/rsi-server`、独立 L2 `packages/rsi-adapter`、`/v1` 路由、存储拆分与 §6 安全修订 |
| `rsi-api-m3-fusion-spec.md` | **M2/M3 企业级融合规范（最新）**：融合 PR #48 与 UEP PR #3 的边界、Ed25519 Proof 签名、方案 C 授权（`console` token + `PR-H1`）、跨机安全与 `/console/v1/*` 契约 |
| `rsi-api-implementation-plan.md` | 早期内嵌 server 版的实现笔记（仅作历史对照；进程与路由落点以 `rsi-api-standalone-design.md` 与 `rsi-api-m3-fusion-spec.md` 为准） |
| `rsi-api-m1-verification.md` | 早期内嵌 M1 验证记录（历史对照；当前代码结构已由 `c092c6a1f` 迁移为独立进程包） |
| `rsi-api-m2-research.md` | M2 前置调研：Codex CLI 实测结论、推荐架构、风险、实施切分 |
| `rsi-api-m2-proposal.md` | M2 实施工单：持久队列、快照口径、交付语义、归一化金样、控制接口（具体包路径统一并入 `packages/rsi-adapter`） |
| `rsi-api-m2-spike-report.md` | M2 Phase 0 三个 spike 的实测数据 |
| `rsi-api-next-steps-plan.md` | 当前可执行的分阶段 PR 栈、依赖图、门禁与已拍板/待拍板项 |
| `rsi-m2-bench.py` | 大 rollout 读取阈值压测脚本 |

## 协作约定

- 分支名 `feat/<topic>`、`fix/<topic>`、`docs/<topic>`，PR 的 base 指 `main`，squash 合并。
- 集成分支是 fork 上的 `feat/rsi-api`：只有它的 owner 直接推，其他人从它切分支后 PR 回它（跨 fork 到 fork 分支是支持的），合入后由 owner 统一推上游。
- 环境：Node ≥ 24、pnpm 11.18.0，`pnpm install`；`pnpm dev` 开 `http://localhost:7365`，数据根 `~/.penguin/dev-data`，不要指向 `~/.penguin/data`（那里是真实 Agent 与密钥）。
- 提交前跑 `pnpm lint`、`pnpm typecheck`，加上改动包相关的 `pnpm test`；涉及主仓零侵入约束时确认 `git diff upstream/main -- packages/server library/db library/project` 为空；文案与 changelog 按仓库既有约定。
- 进度表谁改谁负责：动里程碑或卡点，就在同一个 PR 里更新上表与日期。
