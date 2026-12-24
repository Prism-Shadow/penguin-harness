# 核心层部署后进化锁定封签、校验与 ToolFs 写前拦截

- **Date:** 2026-12-24
- **Type:** feature
- **Scope:** `packages/core`
- **PR:** [#2475](https://github.com/Prism-Shadow/penguin-harness/pull/2475)
- **Issue:** Shared RSI Community [#54](https://github.com/Prism-Shadow/penguin-harness-community/issues/54)

[English](2026-12-24-evolution-freeze-core.md)

在 `packages/core` 中新增 PRFC-0033 定义的部署后进化锁定核心原语，提供规范化 SHA-256 `agent_state/` 封签、上下文打开期默认拒绝完整性校验、只追加审计日志、防符号链接逃逸的写前 `ToolFs` 守护，以及冻结态 Agent 无沙箱会话拒绝能力。

## 细节

- 在 `packages/core/src/state/paths.ts` 新增 `evolutionFreezeSealPath` 与 `evolutionFreezeAuditPath`，分别指向 `<agentDir>/evolution_freeze.json` 与 `<agentDir>/evolution_freeze_audit.jsonl`。
- 新增 `packages/core/src/state/evolution-freeze.ts`，实现 `freezeAgentEvolution`、`unfreezeAgentEvolution`、`readEvolutionFreezeSeal`、`verifyAgentEvolutionFreeze`、`computeFrozenSurfaceManifest`、`appendEvolutionFreezeAudit`、`readEvolutionFreezeAudit` 及独立具名默认拒绝错误（`EvolutionFreezeMissingSealError`、`EvolutionFreezeInvalidSealError`、`EvolutionFreezeSymlinkError`、`EvolutionFreezeTamperedError`、`EvolutionFreezeUnconfinedSessionError`、`EvolutionFreezeWriteDeniedError`）。
- 新增 `packages/core/src/environment/tools/evolution-freeze-guard.ts`（`createFreezeGuardedToolFs`、`assertPathNotFrozenThrough`），覆盖词法路径、末级软链、悬空软链与祖先目录软链的写前拦截，保护 `agent_state/`、冻结封签与审计日志，同时保持 `traces/`、`scratchpad/`、`app/` 与任务工作区可写。
- 接入 `Agent` 上下文装配、`resolveSessionMemory`（新增 `readOnly` 模式，避免冻结态 Agent 在新工作区向磁盘写入 `.workspace`/`MEMORY.md`）、`Environment` 文件端口解析与 `mergeWorktreeMemory`：冻结态 Agent 在每次上下文打开前校验封签，按策略禁用钩子并塑形只读/关闭记忆提示词，拒绝无沙箱会话，并跳过工作树记忆自动合并。
- 在 `packages/core/test/evolution-freeze.test.ts` 中补充单元测试与端到端集成测试。
