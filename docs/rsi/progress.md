# RSI API 开发进度

> 最后更新：2026-12-01（独立进程重构设计定稿）。改这张表的人顺手改这一行。

这份文件只记状态和分工，不重复设计细节；细节看同目录下的计划、调研与验证文档。

## 为什么计划文档在实现仓里

这些文档原先放在 gitignored 的 `design/`，只有本机能看；设计仓 `penguin-harness-design` 用当前 token
访问返回 404（私有或已迁移），协作方拿不到。为了让协作方 clone 下来就能读，2026-12-01 搬到
`docs/rsi/`，和实现一起放在 `feat/rsi-api` 分支上。仓库原有规范是独立验证文档不进实现仓 diff，这个位置是有意为
协作打破它的结果：随 #1985 的 diff 一起评审，需要时单独说明。

## 里程碑

| 里程碑 | 范围 | 载体 | 状态（2026-12-01） |
| --- | --- | --- | --- |
| M0 | PRFC-0028 规范定稿（已修订为独立进程 + `/v1` 路由 + 对称 L2 Adapter） | `rfcs/PRFC-0028-rsi-api.md` 与 `.zh.md`，分支 `docs/prfc-0028-rsi-api` | PR [#1978](https://github.com/Prism-Shadow/penguin-harness/pull/1978) OPEN，已按独立进程方向修订草案，待评审 |
| M1 | 协议核心、独立 L3 进程 `packages/rsi-server`、独立 L2 进程 `packages/rsi-adapter`（Penguin 驱动） | 分支 `feat/rsi-api`（设计稿见 `rsi-api-standalone-design.md`） | 架构调整方案已落盘，待评审确认后将现有 PR [#1985](https://github.com/Prism-Shadow/penguin-harness/pull/1985) 剥离 `packages/server` 并拆分为独立进程 PR 栈 |
| M1 展示页 | `/rsi-api` 协议展示页 | 分支 `feat/rsi-api-landing` | PR [#1979](https://github.com/Prism-Shadow/penguin-harness/pull/1979) OPEN，待同步更新为独立进程端口（`:7373` / `:7374`）与 `/v1` 路由 |
| M2 | Codex CLI `0.172.0` 驱动（并入 `packages/rsi-adapter`） | 仅计划，代码未开工 | `rsi-api-next-steps-plan.md` 阶段 B（架构已对齐独立 Adapter 包） |
| M3 | Benchmark 冻结 pin、`VerificationProof` 签发、Workbench Node 侧直连 `:7373` 联调 | 仅计划，代码未开工 | `rsi-api-next-steps-plan.md` 阶段 C |

M0 里有一项不是任务、是缺输入：PRFC-0028 把外部 AMCP 样例到 `AmspRecord` 的映射标为 M0 阻塞输入，
仓库内没有样例，所以在拿到样例前 M2 的 AMCP 部分无法收口（见 PRFC-0028 第 359 行附近的未决项）。

## 当前卡点

1. **架构方向已决定改为独立进程（待设计评审后动手重构）。** 团队决定不再将 RSI API 做进 Penguin 服务端（`packages/server`）与 `web.db`，改按 `rsi-api-standalone-design.md` 拆为独立 L3 进程 `packages/rsi-server`（`:7373`）与独立 L2 进程 `packages/rsi-adapter`（`:7374`，内置 Penguin 驱动，M2 直接加 Codex 驱动），路由前缀改为 `/v1/*`。原 `#1985` 中的服务端侵入改动将在重构阶段全部撤回。
2. **上游没有写权限。** fork 对 `Prism-Shadow/penguin-harness` 只有 pull，三个 PR 的合并都只能等上游。
3. **#1985 需拆分为独立小 PR。** 按 `rsi-api-standalone-design.md` §7.2 拆为 `packages/rsi-protocol`、`packages/rsi-server`、`packages/rsi-adapter` 三个聚焦 PR，避免单 PR 22.9k 行难以评审。
4. **AMCP 样例没有来源。** 见上节，M2 的 AMCP 映射等外部输入。

## 文档索引

| 文件 | 内容 |
| --- | --- |
| `rsi-api-standalone-design.md` | **最新架构设计**：独立 L3 进程 `packages/rsi-server`、独立 L2 进程 `packages/rsi-adapter`（A 方案 Penguin 驱动）、`/v1` 路由、存储拆分、减法清单与 PR 拆分 |
| `rsi-api-implementation-plan.md` | 早期内嵌 server 版的实现笔记（保留作历史对照；进程与路由落点以 `rsi-api-standalone-design.md` 为准） |
| `rsi-api-m1-verification.md` | M1 已实现范围、未实现的 4 个接口、提交栈、测试结果、Codex 六阶段闭环实测 |
| `rsi-api-m2-research.md` | M2 前置调研：Codex CLI 实测结论、推荐架构、风险、实施切分 |
| `rsi-api-m2-proposal.md` | M2 实施工单：包与入口、快照口径、交付语义、归一化金样、控制接口 |
| `rsi-api-m2-spike-report.md` | M2 Phase 0 三个 spike 的实测数据 |
| `rsi-api-next-steps-plan.md` | 13 个 PR 的执行顺序、依赖图、人工评审门禁、待拍板项 |
| `rsi-m2-bench.py` | 大 rollout 读取阈值压测脚本 |

## 协作约定

- 分支名 `feat/<topic>`、`fix/<topic>`、`docs/<topic>`，PR 的 base 指 `main`，squash 合并。
- 集成分支是 fork 上的 `feat/rsi-api`：只有它的 owner 直接推，其他人从它切分支后 PR 回它（跨 fork
  到 fork 分支是支持的），合入后由 owner 统一推上游。
- 环境：Node ≥ 24、pnpm 11.18.0，`pnpm install`；`pnpm dev` 开 http://localhost:7365，数据根
  `~/.penguin/dev-data`，不要指向 `~/.penguin/data`（那里是真实 Agent 与密钥）。
- 提交前跑 `pnpm lint`、`pnpm typecheck`，加上改动包相关的 `pnpm test`；文案与 changelog 按仓库既有约定。
- 进度表谁改谁负责：动里程碑或卡点，就在同一个 PR 里更新上表与日期。
