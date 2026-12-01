# RSI API 开发进度

> 最后更新：2026-12-01。改这张表的人顺手改这一行。

这份文件只记状态和分工，不重复设计细节；细节看同目录下的计划、调研与验证文档。

## 为什么计划文档在实现仓里

这些文档原先放在 gitignored 的 `design/`，只有本机能看；设计仓 `penguin-harness-design` 用当前 token
访问返回 404（私有或已迁移），协作方拿不到。为了让协作方 clone 下来就能读，2026-12-01 搬到
`docs/rsi/`，和实现一起放在 `feat/rsi-api` 分支上。仓库原有规范是独立验证文档不进实现仓 diff，这个位置是有意为
协作打破它的结果：随 #1985 的 diff 一起评审，需要时单独说明。

## 里程碑

| 里程碑 | 范围 | 载体 | 状态（2026-12-01） |
| --- | --- | --- | --- |
| M0 | PRFC-0028 规范定稿 | `rfcs/PRFC-0028-rsi-api.md` 与 `.zh.md`，分支 `docs/prfc-0028-rsi-api` | PR [#1978](https://github.com/Prism-Shadow/penguin-harness/pull/1978) OPEN，MERGEABLE，等评审 |
| M1 | 协议核心、隔离存储、平台接收端、原生 Adapter（7/11 接口） | 分支 `feat/rsi-api`，98 文件 / +21576 | PR [#1985](https://github.com/Prism-Shadow/penguin-harness/pull/1985) OPEN，MERGEABLE，等评审 |
| M1 展示页 | `/rsi-api` 协议展示页 | 分支 `feat/rsi-api-landing` | PR [#1979](https://github.com/Prism-Shadow/penguin-harness/pull/1979) OPEN，MERGEABLE，等评审 |
| M2 | Codex CLI `0.172.0` 外部 Adapter（5 个堆叠 PR，22–30 人日） | 仅计划，代码未开工 | `rsi-api-next-steps-plan.md` 阶段 B |
| M3 | Benchmark 冻结 pin、`VerificationProof` 签发、Workbench 联调 | 仅计划，代码未开工 | `rsi-api-next-steps-plan.md` 阶段 C |

M0 里有一项不是任务、是缺输入：PRFC-0028 把外部 AMCP 样例到 `AmspRecord` 的映射标为 M0 阻塞输入，
仓库内没有样例，所以在拿到样例前 M2 的 AMCP 部分无法收口（见 PRFC-0028 第 359 行附近的未决项）。

## 当前卡点

1. **#1985 已合 upstream/main，全量 server 测试还没跑。** 冲突 4 个文件已解（server 的
   `package.json`、`src/app.ts`、`tsconfig.json`、`pnpm-lock.yaml`），并顺手把 RSI 路由里指向已搬走的
   `../auth/middleware.js` 改到 `@prismshadow/penguin-library-auth/middleware`。已过：两个新包的 typecheck、
   server 的 typecheck、RSI 的 104 个测试、`pnpm lint`、frozen-lockfile 安装。还差
   `pnpm --filter @prismshadow/penguin-server test` 全量。
2. **上游没有写权限。** fork 对 `Prism-Shadow/penguin-harness` 只有 pull，三个 PR 的合并都只能等上游。
3. **#1985 的体量对评审不友好。** 22.9k 行一个 PR，计划文档自己把 M2 拆成 5 个 PR；是否把 M1 也拆开待定。
4. **AMCP 样例没有来源。** 见上节，M2 的 AMCP 映射等外部输入。

## 文档索引

| 文件 | 内容 |
| --- | --- |
| `rsi-api-implementation-plan.md` | 三层边界、11 个标准接口、五层架构落点、实现前必避的 5 个坑、M1–M3 切分 |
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
