# RSI API 下一步多 PR 执行计划（独立进程 + 企业融合版）

本计划取代早期内嵌 `packages/server` 版本的路径规划，与已落地的独立进程架构（[rsi-api-standalone-design.md](rsi-api-standalone-design.md)）及企业级 M2/M3 融合规范（[rsi-api-m3-fusion-spec.md](rsi-api-m3-fusion-spec.md)）保持一致。计划保存在 `docs/rsi/`，随 `feat/rsi-api` 分支维护。

## 总体变更范围

1. **阶段 A（收口 M1 独立包栈 + Ed25519 签名基线）**：完成 PRFC-0028（[#1978](https://github.com/Prism-Shadow/penguin-harness/pull/1978)）的 Ed25519 签名修订与展示页（[#1979](https://github.com/Prism-Shadow/penguin-harness/pull/1979)）字段对齐；将 `feat/rsi-api` 上已拆出的 `packages/rsi-protocol`、`packages/rsi-server`、`packages/rsi-adapter` 补齐 Ed25519 签发/验签、`.rsi-backups`/`.rsi-locks` 迁出 `skillsDir` 及 `skills.rollback` intent 对账后，按 `PR-R1/R2/R3` 拆分推上游。
2. **阶段 B（M2 Codex CLI `0.172.0` 驱动并入 `packages/rsi-adapter`）**：将 `Prism-Shadow/universal-evolution-protocol#3` 的 Docker/bwrap 隔离 `codex exec`、异步 `eval/jobs/:job_id` 与 artifact 回执融入 `packages/rsi-adapter` 作为 `codex` 驱动，并按 `docs/rsi/rsi-api-m2-proposal.md` 补全持久队列、19 类归一化、Hooks/spool 链路与 6 场景真机验收脚本。
3. **阶段 C（M3 企业级 L3 控制面 + PR #48 独立工作台演进）**：在 `packages/rsi-server` 落地出站 `AdapterClient`（HTTPS/SSRF/加密凭据）、作用域 `console` token、审计日志与 TTL GC，集成 Ed25519 `VerificationProof` 签发、官方 Benchmark + `.rsi/` sidecar 与四阶段实验编排（`/console/v1/*` + SSE）；最后将 `Prism-Shadow/penguin-harness-apps#48` 改造为直连 L3 的独立 App Center 插件，并可选并行推进主仓 `PR-H1`（`WorkbenchRequest.caller`）。

## PR 合入顺序与依赖图

```text
trunk (upstream/main)
├── PR-0A (#1978 docs/prfc-0028-rsi-api)            [待补 Ed25519 signature 规范，需人工评审]
├── PR-0B (#1979 feat/rsi-api-landing)              [已同步 /v1，待与 @prismshadow/rsi-protocol 对齐字段]
├── PR-H1 (独立可选主仓 PR: WorkbenchRequest.caller) [不阻塞 RSI 栈，合入后叠加 owner+human 校验]
└── PR-R1: packages/rsi-protocol (+ Ed25519 Proof 签发/验签 + 标准测试向量)
    ├── PR-R2: packages/rsi-server (M1 独立 L3: rsi.db + blobs + /v1/traces/push + /admin/v1/*)
    └── PR-R3: packages/rsi-adapter (M1 独立 L2 + Penguin 驱动 + backups/locks 迁至 stateDir + rollback 对账)
        ├── M2-PR1 (Codex 持久 SQLite 队列、rollout 发现/游标与 2 GB/14 天配额)
        │   ├── M2-PR2 (codex app-server 读取与 19 类 ThreadItem 归一化)
        │   │   ├── M2-PR3 (hooks.install/status/uninstall + Stop/SessionEnd shim 与 spool)
        │   │   │   └── M2-PR4 (吸收 UEP #3: 隔离 eval.run / async jobs / artifact 回执 + 6 场景签收)
        └── M3-PR1 (packages/rsi-server 企业底座: AdapterClient HTTPS/SSRF + 加密 control token + console token + 审计 + TTL GC)
            └── M3-PR2 (packages/rsi-server Ed25519 密钥与 Proof 签发 + 官方 Benchmark/.rsi/ sidecar + 4 阶段编排 + /console/v1/* + SSE)
                └── M3-PR3 (penguin-harness-apps#48 演进: @penguinharness/rsi-experiment-workbench 接入 L3，补灰/黑盒与仅推模式) [需人工交互评审]
```

### 人工评审门禁集合

- `PR-0A`（[#1978](https://github.com/Prism-Shadow/penguin-harness/pull/1978)）：冻结公共协议规范（含 Ed25519 `VerificationProof` 签名），合入前需人工批准。
- `PR-0B`（[#1979](https://github.com/Prism-Shadow/penguin-harness/pull/1979)）：公开 `/rsi-api` 展示页，合入前需人工交互评审。
- `PR-R1 / R2 / R3`：拆包后的独立运行时基础栈，需核对 `git diff upstream/main -- packages/server library/db library/project` 为空。
- `PR-H1`：唯一触及 Penguin 主仓接口表（`library/workbench` + `packages/server/src/workbenches/routes.ts` + `gen:ifaces`）的小 PR，需主仓维护者评审。
- `M3-PR3`（`penguin-harness-apps#48` 演进版）：修改操作员交互体验与跨机/灰黑盒降级逻辑，合入前需人工交互评审。

---

## 阶段 A：收口 M1 独立包栈与 Ed25519 基线

### PR-0A（#1978）PRFC-0028 规范与签名修订

- **依赖**：无，基于 `main`。
- **文件范围**：`rfcs/PRFC-0028-rsi-api.md`、`rfcs/PRFC-0028-rsi-api.zh.md`。
- **单点变更**：补入 `VerificationProof.signature`（Ed25519 对 `"rsi-proof-sig-v1\0" || proof_sha256` 签名）、L2 公钥配置与第 2 步验签门禁，以及 L3 `/console/v1/*` 作用域授权说明。
- **验证门禁**：`artspec check-rfcs`、`pnpm prettier --check` 与 GitHub Actions 全绿；核对既有 4 组 SHA-256 标准向量不受影响。

### PR-0B（#1979）`/rsi-api` 展示页对齐

- **依赖**：无（`95baec322` 已把 `/v1` 与 `:7373`/`:7374` 同步到位）。
- **文件范围**：`packages/landing/src/lib/rsi-api-protocol.ts` 及关联展示页/changelog。
- **单点变更**：修复 5 处协议字段漂移（`RsiErrorPhase`、`ProofDataCoverage.sessions`、`ProofMetrics.tokens`、`GapReason`、`SessionSnapshot`/`ChildRef` 字段），优先直接复用 `@prismshadow/rsi-protocol` 类型。
- **验证门禁**：`packages/landing` typecheck、deslop、组件测试及 `Deploy Site / build`、`browser-smoke` 全绿。

### PR-R1 `packages/rsi-protocol`（含 Ed25519 Proof 签发/验签）

- **依赖**：无（基于 `upstream/main`）。
- **文件范围**：`packages/rsi-protocol/**`（及根 `pnpm-workspace.yaml` / `tsconfig` 必要引用）。
- **单点变更**：交付纯协议包（零第三方运行时依赖），并在 `types.ts` / `proof.ts` / `hash.ts` 补齐 `ProofSignature`、`signVerificationProof`（Node `node:crypto` Ed25519）与 `verifyVerificationProof` 可选/强制验签逻辑。
- **验证门禁**：`pnpm --filter @prismshadow/rsi-protocol build && typecheck && test` 全绿，既有 4 组 SHA-256 标准向量与新增 Ed25519 篡改/未信任密钥拒绝用例全部通过。

### PR-R2 `packages/rsi-server`（M1 独立 L3 基础服务）

- **依赖**：`PR-R1`。
- **文件范围**：`packages/rsi-server/**`、`pnpm-lock.yaml`。
- **单点变更**：交付独立 L3 平台进程（`rsi.db` 5 表 + `blobs/` + `POST /v1/traces/push` + `/admin/v1/*` + `/healthz`），保持 `packages/server`、`library/db`、`library/project` 零改动。
- **验证门禁**：`pnpm --filter @prismshadow/rsi-server test` 全绿；空目录启动 `penguin-rsi-server serve` 自动初始化 `rsi.db`、`blobs/`、`server.lock` 与 `0600` `admin-token`。

### PR-R3 `packages/rsi-adapter`（M1 独立 L2 + 安全加固）

- **依赖**：`PR-R1`。
- **文件范围**：`packages/rsi-adapter/**`。
- **单点变更**：
  1. 交付独立 L2 多驱动进程（Hono `/v1/*` + `SkillEngine` + `penguin` 驱动）。
  2. **安全加固**：将 `.rsi-backups/` 与 `.rsi-locks/` 从 Agent 可写 `skillsDir` 迁入 `<stateDir>/<profile>/`（仅 `.rsi-staging/` 保留同卷以保证原子 `rename`）；为 `skills.rollback` 补持久化 intent 记录与启动崩溃对账。
  3. 支持配置 `trusted_proof_keys` 并在 `skills.push` 门禁中调用 Ed25519 验签。
- **验证门禁**：`pnpm --filter @prismshadow/rsi-adapter test` 全绿；覆盖跨重启幂等重放、rollback 崩溃注入对账、伪造未签名/错密钥 Proof 拦截（422）。

---

## 阶段 B：M2 Codex CLI `0.172.0` 驱动（并入 `packages/rsi-adapter`）

> 所有 M2 PR 直接落在 `packages/rsi-adapter/src/drivers/codex/` 与队列公共层，不再新建平行的 `@prismshadow/penguin-rsi-adapter` 包。

### M2-PR1 持久队列、Rollout 发现与 `traces.push` 投递

- **依赖**：`PR-R3`。
- **文件范围**：`packages/rsi-adapter/src/{db.ts,queue/**,drivers/codex/rollout.ts,bin.ts,config.ts}`、`packages/rsi-adapter/test/{capture,delivery}.test.ts`。
- **单点变更**：在 `<stateDir>/<profile>/state.db` 落地持久队列与游标表，支持 `codex` rollout 枚举与增量字节游标读取、单调 `revision` 分配、`traces.push` 指数退避重试，以及 2 GB / 14 天配额停采与 `not_captured` gap 生成。
- **验证门禁**：断网重连字节一致、配额停采与恢复 gap、`401/403/409/413` 错误信封全绿；100 行增量读取落库 P95 < 50 ms。

### M2-PR2 `codex app-server` 读取与 19 类归一化

- **依赖**：`M2-PR1`。
- **文件范围**：`packages/rsi-adapter/src/drivers/codex/{app-server.ts,normalize.ts}`、`packages/rsi-adapter/test/{normalize.test.ts,fixtures/codex-0.172.0/**}`。
- **单点变更**：接入 stdio JSON-RPC `codex app-server`，按 4 MiB 软阈值切换 `thread/read` 与分页 `thread/turns/list`，补齐 19 种 `ThreadItem` 金样归一化、`omitted_items` 诊断、`token_count` 对齐与确定性双摘要。
- **验证门禁**：19 类正反金样、未知未来类型降级、50,000 条/16 MiB/64 MiB 边界全绿；`docs/rsi/rsi-m2-bench.py` 4 MiB 内中位数 < 250 ms、RSS 峰值 < 256 MB。

### M2-PR3 Hook 生命周期、`shim` 与 `spool` 通知

- **依赖**：`M2-PR2`。
- **文件范围**：`packages/rsi-adapter/src/drivers/codex/{hooks.ts,shim.ts,executable.ts}`、`packages/rsi-adapter/src/{queue/spool.ts,http/routes.ts,bin.ts}`、`packages/rsi-adapter/test/{hooks,hooks-routes,shim,spool-ingest,hook-store}.test.ts`。
- **单点变更**：实现 `hooks.install`、`hooks.status`、`hooks.uninstall`（备份 `hooks.json`、精准摘除、四态探测），`shim -> spool -> capture` 低延迟通道（空 stdout、exit 0），以及 `install-hooks`/`uninstall-hooks`/`hook`/`spool-once` CLI。附带修复：npm 形态的 `codex`/`codex.cmd` 无法被 `spawn` 直接拉起，新增 `executable.ts` 解析（优先同目录 `codex.js`，否则 `cmd /d /c`）。
- **验证门禁**：并发 shim 写入、满盘保护、部分安装崩溃恢复全绿；正常退出到刷盘 < 1,000 ms。**已通过**（包测试 108 项，真机 codex-cli 0.173.0 完成 install → shim → spool-once → uninstall）。capture 唤醒随 M2-PR4 接入驱动时完成。

### M2-PR4 隔离 `eval.run`、异步 Job（吸收 UEP PR #3）与 6 场景签收

- **依赖**：`M2-PR3`（参考 `Prism-Shadow/universal-evolution-protocol#3` `examples/codex-cli-adapter`）。
- **文件范围**：`packages/rsi-adapter/src/drivers/codex/{eval.ts,docker-cell.ts,driver.ts}`、`packages/rsi-adapter/src/http/routes.ts`、`packages/rsi-adapter/test/eval.test.ts`、`packages/rsi-adapter/scripts/verify-codex-loop.ts`。
- **单点变更**：
  1. 迁移 UEP PR #3 的隔离执行单元（Docker / Bubblewrap / 受限环境白名单、超时进程树清零、artifact 回执与异步 `eval/jobs/:job_id` 恢复），与 `packages/rsi-adapter` 现有 `SkillEngine` 对接。
  2. 提供独立验真脚本跑通 PRFC-0028 首轮 6 大验证场景。
- **状态**：代码与合同测试已落地——`eval.ts`（Docker cell、超时清树、artifact 回执）、`eval-runner.ts`（同步/异步 job、重启对账）、`driver.ts` + `setup.ts`（能力位按隔离探测声明）、`scripts/verify-codex-loop.ts`（逐场景前置检查）。真机基线调整为本机 npm 最新版 **codex-cli 0.173.0**。
- **验证门禁**：超时无残留子进程、不触碰真实 `~/.codex`、真实 `codex-cli 0.173.0` 6 场景闭环（含 Ed25519 Proof 门禁写回与回滚）全绿。**环境阻塞**：本机 Docker 守护进程未运行、WSL 启动失败，6 场景真机签收待可用 Docker 与 provider 凭据后执行。

---

## 阶段 C：M3 企业级 L3 控制面与 PR #48 工作台融合

### M3-PR1 `packages/rsi-server` 企业控制底座

- **依赖**：`PR-R2`（与 `M2-*` 可按协议 Mock 并行，联调依赖 `M2-PR4`）。
- **文件范围**：`packages/rsi-server/src/{db.ts,client/**,service/{crypto,keys,gc,audit}.ts,http/{admin-routes,console-auth}.ts}`、`packages/rsi-server/test/**`。
- **单点变更**：
  1. **出站 `AdapterClient`**：支持 HTTPS、SSRF 阻断（禁用重定向上跳，拦截云元数据与未放行内网/链路地址，支持 CIDR/域名白名单与自定义 CA）。
  2. **凭据加密存储**：远端 `control` token 用 AES-256-GCM 静态加密存库（AAD 绑定 `source_id`），API 永不回显明文。
  3. **作用域 `console` token**：迁移放宽 `rsi_tokens.source_id` 为可空并新增 `agent_id`，支持 `role = "console"` 绑定 `(project_id, agent_id?)` 与分级 scope（`experiment:read`、`experiment:run`、`skills:deploy_approved`、`skills:rollback`、`sources:manage`、`skills:override`、`tokens:manage`）。
  4. **审计与 GC**：新增 `rsi_audit_log` 表记录关键操作；挂载后台定时器调用 `RsiRepo.purgeExpiredRevisions`（默认 30 天 TTL，保留最新修订与 pin）并清理无引用 blob。
- **验证门禁**：SSRF 阻断单测、密文落盘与篡改校验、`console` token 跨 Project/Agent 越权拦截（403/404）、GC 千条清理不阻塞在线请求（< 1s 总耗时 / < 50ms 阻塞）。

### M3-PR2 `packages/rsi-server` Proof 签发、实验编排与 `/console/v1/*`

- **依赖**：`M3-PR1`、`PR-R1`（Ed25519 协议类型）。
- **文件范围**：`packages/rsi-server/src/{proof/**,benchmarks/**,experiments/**,http/console-routes.ts}`、`packages/rsi-server/test/**`。
- **单点变更**：
  1. **Ed25519 密钥与 Proof 签发**：管理 `<dataDir>/signing-keys/`（`0600`），暴露只读公钥端点；从 `v0`/`v1` 对称评测（`runs_per_case >= 2`、五域覆盖度校验、模型/配置可比性核对）签发带 Ed25519 签名的 `VerificationProof`。
  2. **官方 Benchmark + `.rsi/` sidecar**：按 `@penguinharness/rsi-workbench/format`（`benchmark_config.toml` + `CASE-*` + `scoreboard.yaml`）读写题库并自动绑定 `rsi_revision_pins`；将 50/50 分层拆分、round 状态、诊断聚类与比较矩阵写入 `.rsi/` sidecar（零干扰 `computeBenchmarkContentSha256`）；提供 `PR #48` 旧格式转换导入器并**严格拒绝宿主机执行任何上传的 `.mjs/.js` 评分脚本**。
  3. **四阶段实验编排与 `/console/v1/*`**：落地诊断评测 → Trace 拉取与 AMSP 缺陷聚类 → Coach 候选生成 → 保留盲测 → 门禁写回/回滚状态机；提供异步 `202 + run_id` 与 `GET /console/v1/runs/:runId/events` SSE 事件流。
- **验证门禁**：Proof 签发到 L2 验签端到端通过、`["push"]` 源平台侧导出签名交付包、`skills:deploy_approved` 拒绝未达标/篡改候选、禁止上传可执行脚本测试全绿。

### M3-PR3 独立插件 `@penguinharness/rsi-experiment-workbench`（`penguin-harness-apps#48` 演进）

- **依赖**：`M3-PR2`（位于 `Prism-Shadow/penguin-harness-apps` 仓库 `plugins/rsi-experiment-workbench/`）。
- **文件范围**：`plugins/rsi-experiment-workbench/**`。
- **单点变更**：
  1. **Bridge 重构**：废除单端口全局 env 与无认证 loopback，改为按安装实例读取 `{ l3_url, console_token }`（或 `host.socketPath()`），缺配置 fail closed，非 loopback 强制 `https://`，转发 `/console/v1/*` 并用 `WorkbenchResponse.stream` 透传 SSE；若运行在含 `PR-H1` 的宿主上，对写操作额外强制 `caller.via === "human" && caller.role === "owner"` 并透传 `actor`。
  2. **UI 改造**：复用 `PR #48` 表现层（LCS diff、AMSP 时间轴、用例抽屉、得分矩阵、可比性告警、样式），拆掉 700ms 全量 `/state` 轮询改用轻量总览 + 按需拉取 + SSE；按 `session.scopes` 裁剪按钮（无 `sources:manage` 时隐藏配置入口）；接入五域四态覆盖度徽标与 `["push"]` 仅推模式降级（隐藏 L2 拉取/写回，改为导出签名包）；前端目录导入改为上传官方格式或安全转换后的 JSON（剥离 `run_eval.mjs`）。
- **验证门禁**：`npm run pack:plugins` 与 Bridge 安全单测（fail closed、跨 Agent/未配 HTTPS 拒绝、`caller` 拦截、SSE 透传）全绿；浏览器完成白盒双向 + 灰盒 + `["push"]` 三种模式人工交互评审。

### PR-H1（独立可选主仓 PR）透传 `WorkbenchRequest.caller`

- **依赖**：无，可随时基于 `upstream/main` 独立提交。
- **文件范围**：`library/workbench/src/workbench.ts`、`packages/server/src/workbenches/routes.ts`、对应接口表与工作台路由测试。
- **单点变更**：为 `WorkbenchRequest` 增加可选 `caller?: { userId: string; role: "owner" | "member"; via: "human" | "token" }`，由 `workbenches/routes.ts` 填充。
- **验证门禁**：`pnpm gen:ifaces && pnpm typecheck && pnpm lint` 与工作台相关 `vitest` 用例全绿。

---

## 决策状态追踪

### 已拍板（2026-12-02 锁定）

1. **工作台形态**：保持独立 App Center 插件（`@penguinharness/rsi-experiment-workbench`），零侵入内置 `rsi-workbench` 与 `packages/server`。
2. **实验编排归属**：四阶段实验编排直接做进 L3 `packages/rsi-server`，不引入第四个常驻进程。
3. **授权模型（方案 C）**：L3 作用域 `console` token（含分级 scopes 与项目/Agent 绑定）作为硬边界；同步推进可选主仓 `PR-H1`（`WorkbenchRequest.caller`）叠加 `human + owner` 拦截。
4. **Source 配置**：保留 PR #48 工作台配置入口，由 `sources:manage` scope 门控；远端 `control` token AES-256-GCM 加密存 L3 且永不明文回显。
5. **`VerificationProof` 签名**：升级为 L3 私钥签发、L2 公钥验签的 Ed25519 密码学签名。
6. **题库标准**：统一采用内部官方格式（`benchmark_config.toml` + `CASE-*` + `scoreboard.yaml`）+ `.rsi/` sidecar；PR #48 格式仅做安全转换导入，严禁执行上传的 `run_eval.mjs`。

### 仍待拍板 / 待确认项

1. **M0 AMCP 外部映射**：仍缺外部 AMCP 样例到 `AmspRecord` 的字段对照，合入前阻塞 M2 的 AMCP 映射收口。
2. **M2 Hook wire 与队列细节**（来自 `docs/rsi/rsi-api-m2-proposal.md` 第 9 节）：`hook_id` 粒度、Windows `eval.run` 受限隔离账户启用门槛、2 GB / 14 天停采阈值与 4 MiB RPC 软阈值确认。
3. **跨机器自定义 CA / 内网地址白名单配置形态**：企业私有化部署中 L3 `AdapterClient` 的 TLS 信任根与 `RSI_ALLOWED_ADAPTER_CIDRS` 默认策略细则。
4. **M3 实验 Coach / Judge 模型配置来源**：L3 独立运行实验编排时，如何接收并隔离存储企业或项目的 LLM API 凭据（CLI 配置 vs 加密凭据文件）。
