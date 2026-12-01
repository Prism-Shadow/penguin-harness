# RSI API 下一步多 PR 执行计划

本计划把 PRFC-0028 的剩余工作拆为 13 个按顺序可验证的 PR，覆盖三个阶段。计划保存在 `docs/rsi/`，随 `feat/rsi-api` 分支推送到 fork，不进入业务代码 diff。

## 总体变更范围

1. 阶段 A 收口现有 M1 栈，把已打开的规范 PR [#1978](https://github.com/Prism-Shadow/penguin-harness/pull/1978)、展示页 PR [#1979](https://github.com/Prism-Shadow/penguin-harness/pull/1979) 与 M1 运行时 PR [#1985](https://github.com/Prism-Shadow/penguin-harness/pull/1985) 解冲突、过全平台 CI 并合入 `main`。
2. 阶段 B 落地 M2 Codex CLI `0.172.0` 外部 Adapter，新增私有 workspace 包 `@prismshadow/penguin-rsi-adapter`，按 5 个堆叠 PR 交付持久队列、历史读取与 19 类归一化、Hook 与通知、隔离评测与 Skill 写回，以及真机 6 场景闭环签收。Phase 0 实测已完成并记录在 `docs/rsi/rsi-api-m2-spike-report.md`，详细技术边界见 `docs/rsi/rsi-api-m2-proposal.md`。
3. 阶段 C 完成独立收尾与 M3 平台编排，包含展示页协议字段对齐、M1 原生 `skills.rollback` 崩溃窗口对账、平台出站 HTTP Adapter 客户端、非 Pin 修订 30 天 TTL 自动 GC、Benchmark 冻结与 `VerificationProof` 签发，以及 Web 与 Workbench 管理界面。

## PR 合入顺序与依赖图

```text
trunk (upstream/main @ 1e20a8fe3)
├── PR-0A (#1978 docs/prfc-0028-rsi-api)            [独立，MERGEABLE，CI 绿灯，待人工评审]
├── PR-0B (#1979 feat/rsi-api-landing)              [独立，MERGEABLE，全平台 CI 绿灯，待人工评审]
├── PR-0C (#1985 feat/rsi-api, M1)                  [独立于 0A/0B，当前 CONFLICTING 且缺 CI，最先处理]
│   ├── PR-F1 (展示页协议字段对齐)                   [等待 PR-0B 与 PR-0C]
│   ├── PR-F2 (M1 rollback 崩溃窗口 intent 对账)     [等待 PR-0C，可与 M2 并行]
│   └── M2-PR1 (契约补充、Adapter 骨架与持久队列)    [等待 PR-0C 与 M2 五项决策拍板]
│       └── M2-PR2 (Codex app-server 读取与 19 类归一化)
│           └── M2-PR3 (Hook 生命周期、shim 与 spool 通知)
│               └── M2-PR4 (隔离 eval.run、Skill 写回与原生 4 路由能力裁剪)
│                   └── M2-PR5 (真机 6 场景对接脚本与 M2 签收)
│                       └── M3-PR1 (平台出站客户端与 30 天 TTL GC)
│                           └── M3-PR2 (Benchmark 冻结 Pin 与 Proof 签发)
│                               └── M3-PR3 (Web 与 Workbench 管理及异常恢复 UI) [待人工交互评审]
```

### 人工评审门禁集合

- `PR-0A`（[#1978](https://github.com/Prism-Shadow/penguin-harness/pull/1978)）冻结公共协议规范，当前 `REVIEW_REQUIRED`，合入前需人工批准。
- `PR-0B`（[#1979](https://github.com/Prism-Shadow/penguin-harness/pull/1979)）新增公开 `/rsi-api` 页面，当前 `REVIEW_REQUIRED`，合入前需人工交互评审。
- `PR-0C`（[#1985](https://github.com/Prism-Shadow/penguin-harness/pull/1985)）引入 M1 核心表与 `/api/rsi/v1` 运行时，当前 `REVIEW_REQUIRED` 且 `CONFLICTING`，解冲突并跑通全平台 CI 后需人工评审。
- `M3-PR3` 修改工作台与 Web 管理交互，合入前需人工交互评审。
- `M2-PR1` 启动前需拍板 5 项产品与契约边界，见文末“开工前待拍板项”。

## 阶段 A：收口现有 M1 栈

### PR-0A（#1978）PRFC-0028 规范文档

- [ ] 依赖：无，直接基于 `main`。
- [ ] 文件范围：`rfcs/PRFC-0028-rsi-api.md`、`rfcs/PRFC-0028-rsi-api.zh.md`。
- [ ] 单点变更：完成评审并合入 PRFC-0028 中英文规范。
- [ ] 可见结果：`#1978` 合入 `main`，后续 M2 与 M3 PR 直接引用主干 RFC 路径。
- [ ] Unit：GitHub Actions `check-rfcs`、`style (prettier)`、`ci` 全绿，当前实测已通过。
- [ ] Live：在主干检出后核对中英文目录、锚点与 4 组 SHA-256 标准测试向量渲染完整。
- [ ] Perf：纯文档变更，无运行时性能项。

### PR-0B（#1979）`/rsi-api` 展示页

- [ ] 依赖：无，直接基于 `main`。
- [ ] 文件范围：`packages/landing/**`、`packages/docs/src/lib/strings*.ts`、`changelog/unreleased/2026-11-29-rsi-api-landing-page*.md`。
- [ ] 单点变更：完成交互评审并合入 `/rsi-api` 协议展示页。
- [ ] 可见结果：官网可访问 `/rsi-api`，协议交互回放与架构图上线。
- [ ] Unit：Linux、macOS、Windows 全套 CI 与 `Deploy Site / build` 全绿，当前实测已通过。
- [ ] Live：在本地预览打开 `/rsi-api`，核对架构图、回放播放器与复制提示词按钮交互正常，通过人工评审。
- [ ] Perf：`Deploy Site / build` 与 `browser-smoke` 耗时不超过主干基线 20%，当前 CI 实测 `build` 约 3 分 03 秒、`browser-smoke` 约 6 分 52 秒。

### PR-0C（#1985）M1 运行时同步主干、解冲突并合入

当前实测基线：`#1985` 基线为 `a51596a97`，HEAD 为 `f4433ea43`，远端 `upstream/main` 已推进 15 个提交至 `1e20a8fe3`（包含 `#1931` machines/terminals 域迁移、`#1932` plugin 域迁移、`#1975` `gen-ifaces` 拆分、`#1977` 静态特征与插件准入、`#1984` `check-rfcs`）。本地 `git merge-tree` 实测 `packages/server/package.json` 与 `pnpm-lock.yaml` 存在冲突；GitHub 上 `f4433ea43` 尚无通过的 `CI` 运行，前一次 `CI` 运行 `46427643790` 为 `action_required`，`Label RFC PRs` 运行 `46549331025` 失败。

- [ ] 依赖：无，但必须先同步最新 `upstream/main`。
- [ ] 文件范围：`#1985` 现有 61 个文件及合并主干必需的 `packages/server/package.json`、`pnpm-lock.yaml`、必要装配点（`packages/server/src/platform.ts`、`app.ts`、`gen:ifaces` 产物），不顺带引入 M2 或 M3 代码。
- [ ] 单点变更：合并最新 `upstream/main` 解冲突、确认维护者放行 fork 工作流 CI，排查 `Label RFC PRs` 失败原因并令全套跨平台 CI 绿灯。
- [ ] 可见结果：PR `#1985` 的 `mergeable` 变为 `MERGEABLE`，HEAD 上全部必选 GitHub Actions 绿灯，具备合入条件。
- [ ] Unit：本地与 CI 通过 `pnpm --filter @prismshadow/rsi-protocol test`（252 项）、`library/db`（82 项）、`library/rsi`、`packages/server` RSI 与关联套件（`rsi-ingest`、`rsi-native-adapter`、`amsp-routes`、`authz`、`me-drafts`、`errors`、`plugin-modules`）、`penguin-cli` `tsup-target`、`gen:ifaces`、typecheck、oxlint、prettier 与 `git diff --check`。
- [ ] Live：执行 `pnpm --filter @prismshadow/penguin-server exec tsx scripts/verify-rsi-codex-loop.ts`，驱动真实 `codex-cli 0.172.0` 跑通 6 阶段闭环，断言 `v0` 得分 0 到 `v1` 得分 100 且回滚后 `SKILL.md` 逐字节恢复。
- [ ] Perf：先在解冲突前记录本地 `library/rsi` 与 `packages/server` RSI 套件耗时作为基线；合入主干后单测耗时增幅超过 30%、出现 SQLite 锁超时，或 `verify-rsi-codex-loop.ts` 单次 6 阶段耗时超过 240 秒（M1 实测基线为 79.2 秒，其中 Stage 1 为 324 ms、Stage 3 为 8 ms、Stage 6 为 16 ms）均判定失败。

## 阶段 B：M2 Codex CLI `0.172.0` 外部 Adapter（预计 22 至 30 人日）

所有 M2 PR 按顺序堆叠在 `PR-0C` 合入后的 `main` 之上。开工前先拍板文末 5 项决策。

### M2-PR1 协议契约补充、Adapter 骨架与来源机持久队列（5 至 7 人日）

- [ ] 依赖：`PR-0C` 合入，以及 5 项待拍板决策定案。
- [ ] 文件范围：`packages/rsi-protocol/src/types.ts`（补充 `hooks.*` 与 `eval.run` wire 类型与校验）、新建 `packages/penguin-rsi-adapter/{package.json,tsconfig.json,tsup.config.ts,src/cli.ts,src/config.ts,src/http/{routes,auth}.ts,src/state/db.ts,src/queue/{capture,deliver}.ts,src/harness/codex/rollout.ts,test/{capture,delivery,http}.test.ts}`、根 `pnpm-lock.yaml`。
- [ ] 单点变更：建立独立来源机守护进程与 SQLite WAL 单写者队列，从真实 Codex rollout 发现并增量读取会话，分配单调 `revision` 按指数退避推送到 M1 平台，强制执行 2 GB 与 14 天配额停采及 `not_captured` gap。
- [ ] 可见结果：打包后的 `penguin-rsi-adapter` 可在空目录运行 `init`、`serve`、`status`、`doctor`，持续将本地 Codex rollout 推送到运行中的 Penguin server。
- [ ] Unit：断网重启、ack 丢失重发字节一致、并发 pull 与 push、2 GB 与 14 天停采及恢复 gap、`401/403/409/413` 错误信封、frozen install 校验全绿。
- [ ] Live：启动本地 M1 Penguin server 与 `penguin-rsi-adapter serve`，在隔离 `CODEX_HOME` 执行一次真实 `codex exec`，验证 rollout 自动入队推送并在 server 项目 RSI API 查到一致的双摘要，断网重连后无数据丢失。
- [ ] Perf：用 100 行增量 rollout 基准测读取与入队事务延迟；Phase 0 实测游标续读基线为 0.53 ms，单次 100 行增量读取加落库 P95 超过 50 ms 判定失败。

### M2-PR2 Codex `app-server` 历史读取与 19 类归一化（4 至 6 人日）

- [ ] 依赖：`M2-PR1`。
- [ ] 文件范围：`packages/penguin-rsi-adapter/src/harness/codex/{app-server,normalize,rollout}.ts`、`packages/penguin-rsi-adapter/test/{normalize.test.ts,fixtures/codex-0.172.0/**}`。
- [ ] 单点变更：接入 stdio JSON-RPC `codex app-server`，按 4 MiB 软阈值在 `thread/read` 与分页 `thread/turns/list` 间切换，补齐 19 种 `ThreadItem` 金样归一化、`omitted_items` 诊断日志与 `token_count` 对齐。
- [ ] 可见结果：任意已知 thread ID 经 RPC 或 rollout 回退均产出确定性 `SessionSnapshot`，重复 capture 产出相同 `content_sha256` 与 `metadata_sha256`。
- [ ] Unit：19 种 `ThreadItem` 正反金样、未知未来类型降级、空 `thread/list` 兜底、4 MiB 切换边界、50,000 条与 16/64 MiB 限额测试全绿。
- [ ] Live：用真实 `codex-cli 0.172.0` 生成含命令执行、文件修改与多轮回复的会话，经 `POST /api/rsi/v1/traces/pull` 拉取两次，断言记录序列与双摘要一致且宿主配置字节未变。
- [ ] Perf：复用 `docs/rsi/rsi-m2-bench.py` 在 20,001 行（约 4.19 MiB）与 50,001 行合成 rollout 上实测；Phase 0 实测基线分别为 127 至 155 ms 与 348.54 ms，4 MiB 内全读中位数超过 250 ms 或分页路径 RSS 峰值超过 256 MB 判定失败。

### M2-PR3 Hook 生命周期、`shim` 与 `spool` 通知（3 至 4 人日）

- [ ] 依赖：`M2-PR2`。
- [ ] 文件范围：`packages/penguin-rsi-adapter/src/harness/codex/{hooks,shim}.ts`、`packages/penguin-rsi-adapter/src/queue/capture.ts`、`packages/penguin-rsi-adapter/src/http/routes.ts`、`packages/penguin-rsi-adapter/test/hooks.test.ts`。
- [ ] 单点变更：实现 `hooks.install`、`hooks.status`、`hooks.uninstall`（含 `hooks.json` 备份与精准摘除、`/hooks` 四态探测）、轻量 `shim -> spool -> capture` 低延迟唤醒链路，以及显式配置下开启的共享 daemon `thread/started` 通知。
- [ ] 可见结果：经 CLI 或 HTTP 安装 Stop 与 SessionEnd Hook 不破坏用户原有配置，信任态准确反映 `pending_trust` 到 `active`，卸载后原文件逐字节还原。
- [ ] Unit：配置缺席与损坏、用户已有条目保留、索引位移、部分安装崩溃恢复、满盘保护、空格路径与并发 shim 写入测试全绿。
- [ ] Live：在隔离临时 `CODEX_HOME` 驱动真实 Codex TUI 完成 `/hooks` 信任流程，观测 `pending_trust -> active -> modified -> active` 全流转及 Stop 与 SessionEnd 触发 capture，卸载后核对原配置文件哈希。
- [ ] Perf：测量 `shim` 启动到 `fsync` 落盘与 `/exit` 到 `SessionEnd` 刷盘耗时；Phase 0 实测基线为 shim 内部 19 至 54 ms、退出到刷盘 295 至 348 ms，正常退出刷盘超过 1,000 ms 或 shim 输出非空 stdout 判定失败。

### M2-PR4 隔离 `eval.run`、线上 Skill 写回与原生 4 路由能力裁剪（6 至 8 人日）

- [ ] 依赖：`M2-PR3`。
- [ ] 文件范围：`packages/penguin-rsi-adapter/src/harness/codex/{eval,skills}.ts`、`packages/penguin-rsi-adapter/src/state/db.ts`、`packages/penguin-rsi-adapter/src/http/routes.ts`、`packages/penguin-rsi-adapter/test/{eval,skills}.test.ts`、`packages/server/src/rsi/routes.ts`、`packages/server/test/rsi-native-adapter.test.ts`。
- [ ] 单点变更：实现来源机 `eval.run`（隔离目录、环境白名单、超时清进程树、真实 session 索引落库）与持久化五步 `skills.push`/`skills.rollback`（含崩溃重启 journal 对账），同时把原生 Penguin `/info` 的 `hooks.install` 与 `eval.run` 强制裁剪为 `false` 以匹配既有 `501` 行为。
- [ ] 可见结果：来源机重启后仍保持 `skills.push` 幂等与可回滚，`eval.run` 超时后无残留子进程且不污染真实 `CODEX_HOME`，原生 `/info` 声明与 4 路由实际行为一致。
- [ ] Unit：越界路径与重解析点拒绝、超时进程树清零、无 thread ID 拒绝造假、每个 rename 与 DB 间隙崩溃注入恢复、原生 4 路由 `401/403/501` 与未知路由 `404` 全绿。
- [ ] Live：经 HTTP 调用 `eval.run` 执行真实正常用例与超时用例，验证结束后子进程数为 0 且真实 `~/.codex` 未被触碰；再经真实 `VerificationProof` 完成 `skills.push -> 重启 daemon -> 幂等重放 -> skills.rollback`，逐文件比对基线哈希。
- [ ] Perf：先测本地单进程基准，再测超时终止与写回耗时；超时触发后进程树清零超过 3 秒，或 10 文件以内小包 `skills.push` 本地原子写盘（不含 Proof 计算）超过 200 ms 判定失败。

### M2-PR5 端到端 6 场景对接脚本与 M2 签收（4 至 5 人日）

- [ ] 依赖：`M2-PR4`。
- [ ] 文件范围：`packages/server/scripts/verify-rsi-adapter-codex.ts`、`packages/penguin-rsi-adapter/README.md`、`changelog/unreleased/*rsi-api-m2*.md`。
- [ ] 单点变更：新增正式对接验证脚本，驱动打包后的 `penguin-rsi-adapter` 与真实 M1 Penguin server 跑通 PRFC-0028 的 6 个首轮验证场景并输出脱敏签收报告。
- [ ] 可见结果：一条命令完成 6 场景闭环验证并产出可复核证据。
- [ ] Unit：脚本内断路器、fixture grader 与校验器自检通过，`pnpm format:check` 与 `pnpm lint` 全绿。
- [ ] Live：完整运行 PRFC 6 场景签收单（1 发现与按 ID 纯读、2 B1 通知与 B2 TUI 信任、3 仲裁与 pin、4 缺口与子会话去重、5 写回与重启回滚、6 8 案乘 2 次真实 `eval.run` 评测与 Proof 门禁），保留脱敏原始记录。
- [ ] Perf：记录单次 6 场景总耗时、各阶段 P95 延迟与内存峰值，建立 M2 端到端基线；任何子进程残留数大于 0 或单次 `eval.run` 突破配置 deadline 判定失败。

## 阶段 C：独立收尾项与 M3 平台编排

其中 `PR-F1` 与 `PR-F2` 不阻塞 M2 主线，可在对应前置合入后穿插推进。

### PR-F1 展示页协议字段对齐（独立收尾）

- [ ] 依赖：`PR-0B`（`#1979`）与 `PR-0C`（`#1985`）。
- [ ] 文件范围：`packages/landing/src/lib/rsi-api-protocol.ts` 及关联组件与测试。
- [ ] 单点变更：修正 `docs/rsi/rsi-api-implementation-plan.md` 第 5 节记录的 5 处字段漂移（`RsiErrorPhase`、`ProofDataCoverage.sessions`、`ProofMetrics.tokens`、`GapReason`、`SessionSnapshot`/`ChildRef` 补充字段），或直接类型复用 `@prismshadow/rsi-protocol`。
- [ ] 可见结果：`/rsi-api` 契约定义与 `@prismshadow/rsi-protocol` 完全一致。
- [ ] Unit：`packages/landing` typecheck、deslop 测试与组件测试全绿。
- [ ] Live：本地打开 `/rsi-api` 核对契约面板字段与示例 JSON 渲染正常。
- [ ] Perf：静态页面数据对齐，构建耗时不超过主干基线 10%。

### PR-F2 M1 原生 `skills.rollback` 崩溃窗口硬化（独立收尾）

- [ ] 依赖：`PR-0C`（`#1985`）。
- [ ] 文件范围：`library/rsi/src/rsi-repo.ts`、`packages/server/src/rsi/native-skills.ts`、`packages/server/test/rsi-native-adapter.test.ts`。
- [ ] 单点变更：为原生 `skills.rollback` 增加持久化 intent 记录与启动对账，关闭“磁盘 swap 完成但 DB 提交前进程被 kill”的恢复窗口。
- [ ] 可见结果：模拟进程在磁盘交换与 DB 提交间被终止后重启，服务按磁盘哈希自动完成或回退该次 rollback。
- [ ] Unit：新增崩溃窗口故障注入与重启对账测试全绿。
- [ ] Live：在测试 server 触发中断并重启进程，核对磁盘哈希与 DB `restored_at`、epoch 一致。
- [ ] Perf：无挂起 intent 时启动对账额外耗时超过 5 ms 判定失败。

### M3-PR1 平台出站 Adapter 客户端与 30 天 TTL 自动 GC

- [ ] 依赖：`M2-PR5`，以及远端 `control` token 持久化加密方案定案。
- [ ] 文件范围：`library/rsi/src/**`、`packages/server/src/rsi/{client,gc,admin-routes,module}.ts`、`packages/server/test/rsi-*.test.ts`。
- [ ] 单点变更：在 Penguin server 实现面向远端外部 Adapter 的出站 HTTP 客户端（`info`、`traces.list/pull`、`skills.pull/push/rollback`、`eval.run`）与非 Pin 修订 30 天 TTL 后台清理任务。
- [ ] 可见结果：平台可通过项目 RSI 管理 API 主动驱动远端 Codex Adapter，过期且未 pin 的修订自动释放 blob。
- [ ] Unit：出站鉴权、超时重试、只推模式拦截、TTL GC 保留 pinned 修订测试全绿。
- [ ] Live：对接真实运行中的 `penguin-rsi-adapter`，经 Penguin 管理 API 跑通拉取轨迹、触发评测、写回 Skill 与回滚全链路。
- [ ] Perf：先测空库与千条基线；GC 批量清理 1,000 条过期修订总耗时超过 1 秒或阻塞在线 HTTP 请求超过 50 ms 判定失败。

### M3-PR2 Benchmark 自动冻结 Pin 与 `VerificationProof` 签发

- [ ] 依赖：`M3-PR1`，以及确定升级 `@penguinharness/rsi-workbench/format` 或旁路存储 Proof 工件。
- [ ] 文件范围：`packages/server/src/rsi/**` 及 Workbench format 适配层。
- [ ] 单点变更：打通 Workbench Benchmark 冻结与 `rsi_revision_pins` 绑定，从 `v0` 与 `v1` 评测结果自动计算并签发 `VerificationProof`。
- [ ] 可见结果：工作台优化闭环产出可直接通过 `skills.push` 8 步校验的 Proof 工件，源修订受 pin 保护。
- [ ] Unit：Proof 签发与校验往返一致、缺域覆盖度阻断、pin 生命周期测试全绿。
- [ ] Live：在真实项目中冻结 Benchmark、运行 `v0` 与 `v1` 评测并把生成的 Proof 直接提交给 `skills.push`，断言门禁通过与回滚正常。
- [ ] Perf：单次 Proof 规范化与哈希计算超过 50 ms 判定失败。

### M3-PR3 Web 与 Workbench 管理与异常恢复 UI（需人工评审）

- [ ] 依赖：`M3-PR2`。
- [ ] 文件范围：`packages/web/**` 及对应 Workbench 前端界面。
- [ ] 单点变更：新增外部 Source 与 Token 管理页、外部会话浏览与覆盖度警告、六类确定性异常恢复引导，并在仅出站（`["push"]`）模式下自动隐藏主动拉取与写回入口。
- [ ] 可见结果：用户在 Web 端可完成外部源接入、查看覆盖度、执行带 Proof 门禁的 Skill 升级与一键回滚。
- [ ] Unit：前端组件、状态、typecheck、oxlint 全绿。
- [ ] Live：在真实浏览器走查源接入、token 轮换、仅推模式隐藏入口、六类异常恢复与回滚交互，通过人工评审。
- [ ] Perf：先测主干现有会话页首屏加载与列表渲染基线；新页面首屏与列表渲染劣化超过 15% 或 `browser-smoke` 失败判定不通过。

## 开工前待拍板项

以下 5 项来自 `docs/rsi/rsi-api-m2-proposal.md` 第 9 节，属于产品与契约取舍，无法仅靠跑实验决定，需在启动 `M2-PR1` 前确认（不阻塞 `PR-0C` 解冲突）：

1. 包发布与默认绑定：M2 维持 `@prismshadow/penguin-rsi-adapter` 私有 workspace 包，`agent_id` 默认 `codex` 并允许显式覆盖。
2. Hook wire 格式：单 handler 对应单 `hook_id`、`GET /hooks/status` 返回 `{ hooks: HookStatus[] }`、M2 仅支持 `local_buffer`、卸载默认不清空缓冲、未安装时 `current_hash` 取空串。
3. Windows `eval.run` 隔离门槛：仅在已验证受限 OS 账户或隔离 VM runner 下声明 `eval.run=true`，否则 `/info` 声明 `eval.run=false`。
4. 队列配额与超大整包：采用十进制 2 GB 与 14 天停采；仅 push 部署遇到不可拆的超过 16 MiB 整包时保留本地并报 `payload_too_large`。
5. 实时通知与读取阈值：默认常开 rollout watcher，共享 daemon 发现默认关闭（显式配 socket 才开），全量 RPC 读取软阈值默认 4 MiB 且可配置。

## 当前仍未验证的项

- PR `#1985` 合并 `upstream/main`（`1e20a8fe3`）后的冲突解决范围（尤其是 `#1932` plugin 域迁移与 `#1975` `gen-ifaces` 拆分）及全仓 Linux、macOS、Windows CI。
- 真实 Codex TUI 接入共享 daemon、跨客户端逐 turn 通知，以及 Windows 受限沙箱下的 `eval.run` 文件系统隔离。
- M3 平台侧加密存储远端 `control` token 的密钥管理方案、`@penguinharness/rsi-workbench/format` 升级还是旁路存储 Proof 工件的接口取舍，以及多进程写 `rsi_*` 表与 blob 时的数据库级并发协调。
- Claude Code 与 OpenCode 外部 Adapter 及 M0 AMCP 到 `AmspRecord` 的完整规范化映射。
