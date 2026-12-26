# Extract pure wire-DTO subpaths and collapse server API facade

- **Date:** 2026-12-27
- **Type:** refactor
- **Scope:** `server`, `library`
- **PR:** [#2547](https://github.com/Prism-Shadow/penguin-harness/pull/2547)

[中文版](2026-12-27-api-types-facade-slim.zh.md)

Extracted browser-safe wire-DTO subpaths across all 16 domain libraries and collapsed `packages/server/src/api/types.ts` (`@prismshadow/penguin-server/api`) from 1,317 lines to 275 lines while preserving every previously exported type and runtime symbol unchanged.

## Details

- Added `./types` subpaths (browser-safe wire DTOs, wire events, and shared constants) to `library/agent-api`, `library/auth`, `library/http`, `library/machine`, `library/model`, `library/observability`, `library/project`, and `library/trace`, keeping backwards-compatible re-exports in every original source file.
- Separated Node-only and server-only symbols out of existing pure wire-DTO subpaths: moved `AgentConfigView`, `AgentListItem`, `ModuleActor`, and `AgentCreation` from `library/agent/src/types.ts` to `library/agent/src/contract.ts`; moved `WebFiles` from `library/setting/src/types.ts` to `library/setting/src/theme-store.ts`; and moved `WorkspaceFileContent`, `WorkspaceFileStream`, `WorkspaceFileReadOptions`, and `WorkspaceFileStat` from `library/workspace/src/types.ts` to `library/workspace/src/contract.ts`.
- Consolidated remaining wire DTOs and stream event unions into `library/organization/src/types.ts`, `library/plugin/src/types.ts`, `library/session/src/contract.ts`, `library/setting/src/types.ts`, `library/workbench/src/api-types.ts`, `library/workspace/src/drafts.ts`, and `library/workspace/src/types.ts`.
- Collapsed `packages/server/src/api/types.ts` to `UiPrefs` / `PrefsResponse`, `ServerEvent` / `MachineEvent` / `ScheduleServerEvent`, `export type *` forwards over all 17 pure wire-DTO subpaths across 16 domain libraries (with `library/workspace` contributing both `./drafts` and `./types`), explicit disambiguations for structurally duplicated names, and the 17 runtime constant/helper exports.
