# Minimal-Mock Unit-Test Harness Cleanup

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/session`, `library/trace`, `library/workbench`, `library/agent`, `library/setting`, `library/model`, `library/messaging`, `library/platform`, `packages/server`, `packages/desktop`
- **PR:** [#2654](https://github.com/Prism-Shadow/penguin-harness/pull/2654)

[中文版](2027-01-02-test-unit-harness-cleanup.zh.md)

## Details

- Exported canonical `uniqueSessionId`, `makeTestSessionRow`, and `sessionRow` from `library/session/test/testing.ts`, and delegated duplicate session row builders in `library/trace`, `library/messaging`, `library/platform`, and `packages/server` test helpers to it.
- Backed standalone route and domain harnesses with real `:memory:` SQLite repositories and runtime registries instead of in-memory copies: `library/trace/test/route-app.ts` (`SessionsRepo`, `ScopeNodesRepo`, `ProjectsRepo`, `MembersRepo`, `ProjectAccess`, `ChannelHub`), `library/trace/test/helpers.ts` (`SessionSources`), `library/workbench/test/route-app.ts` (`ScopeNodesRepo`, `ProjectsRepo`, `MembersRepo`, `AgentsRepo`, `ProjectAccess`, `ChannelHub`; removed `StubProjects`, `StubMembers`, `StubAgentIndex`, `StubAccess`), and `library/agent/test/helpers.ts` (`AgentsRepo`, `SessionSources`, SQLite-backed `TestAccess`; removed `MemoryAgentIndex`).
- Delegated `userRow`/`uniqueUser`/`testUser` helpers in `library/trace`, `library/workbench`, `library/agent`, `library/setting`, and `library/model` to `makeTestUserRow` from `library/principal/test/testing.ts`.
- Switched `packages/server/test/setup/temp-roots.ts` to import `removeTempRoots` directly from `@prismshadow/penguin-testing` so pure unit tests no longer eagerly import `src/app.ts`, `HmrHost`, or plugins, and replaced duplicate `makeTraceHarness`, `writeTraceFile`, and `waitFor` implementations in `packages/server/test/helpers.ts` and `library/platform/test/helpers.ts` with re-exports.
- Switched `packages/desktop/test/helpers/windows-artifacts.ts` to `makeTempRoot` from `@prismshadow/penguin-testing`.
- Kept existing test files, `package.json` manifests, and `pnpm-lock.yaml` completely unchanged.
