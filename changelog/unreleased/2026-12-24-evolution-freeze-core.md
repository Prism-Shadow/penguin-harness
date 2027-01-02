# Core Post-Deployment Evolution Freeze seal, verification, and ToolFs guard

- **Date:** 2026-12-24
- **Type:** feature
- **Scope:** `packages/core`
- **PR:** [#2475](https://github.com/Prism-Shadow/penguin-harness/pull/2475)
- **Issue:** Shared RSI Community [#54](https://github.com/Prism-Shadow/penguin-harness-community/issues/54)

[中文版](2026-12-24-evolution-freeze-core.zh.md)

Added the core Post-Deployment Evolution Freeze primitives from PRFC-0033 (`packages/core`), providing canonical SHA-256 `agent_state/` sealing, fail-closed context-open integrity verification, append-only audit logging, symlink-safe pre-IO `ToolFs` write blocking, and unconfined-session refusal for frozen Agents.

## Details

- Added `evolutionFreezeSealPath` and `evolutionFreezeAuditPath` under `packages/core/src/state/paths.ts` for `<agentDir>/evolution_freeze.json` and `<agentDir>/evolution_freeze_audit.jsonl`.
- Added `packages/core/src/state/evolution-freeze.ts` implementing `freezeAgentEvolution`, `unfreezeAgentEvolution`, `readEvolutionFreezeSeal`, `verifyAgentEvolutionFreeze`, `computeFrozenSurfaceManifest`, `appendEvolutionFreezeAudit`, `readEvolutionFreezeAudit`, and typed fail-closed errors (`EvolutionFreezeMissingSealError`, `EvolutionFreezeInvalidSealError`, `EvolutionFreezeSymlinkError`, `EvolutionFreezeTamperedError`, `EvolutionFreezeUnconfinedSessionError`, `EvolutionFreezeWriteDeniedError`).
- Added `createFreezeGuardedToolFs` and `assertPathNotFrozenThrough` in `packages/core/src/environment/tools/evolution-freeze-guard.ts` to block writes targeting `agent_state/`, the freeze seal, or the audit log across lexical paths, leaf symlinks, dangling symlinks, and ancestor directory symlinks while preserving Writable Runtime Ephemera (`traces/`, `scratchpad/`, `app/`, `workspaces/`).
- Wired `Agent` context assembly, `resolveSessionMemory` (`readOnly` mode so frozen Agents never create `.workspace`/`MEMORY.md` files on disk), `Environment` file-system port resolution, and `mergeWorktreeMemory` so frozen Agents verify their seal on every context open, strip disabled hooks, inject the read-only notice (or omit memory when `memory_mode` is `disabled`), refuse unconfined Sessions, and skip worktree memory merges.
- Added unit and integration coverage in `packages/core/test/evolution-freeze.test.ts`.
