# Shared Test Host, Library Lift Chain, and `pek test`

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `packages/testing`, `library/toolchain`, `packages/server`, `packages/web`, `library`
- **PR:** [#2653](https://github.com/Prism-Shadow/penguin-harness/pull/2653)

[中文版](2027-01-02-test-lift-setup.zh.md)

## Details

- Added private workspace package `@prismshadow/penguin-testing` providing `@Module()` + `@Bind("<env>")` lift-chain composition (`TestHostModule`, `composeLiftChain`, `sortDomainsTopologically`, `collectEdgeReplacements`, `withEnv`), shared system-edge stand-ins (`lazyTempRoot`, `makeTempRoot`, `removeTempRoot`, `canCreateSymlink`, `fakeFetch`, `stubFetch`, `jsonResponse`, `fetchFailed`, `SseParser`, `manualClock`, `switchTimeZone`, `waitFor`, `setupLibraryHost`), and dynamic `serverWorkspaceAliases()`.
- Added `pek test` in `library/toolchain` so host packages (`packages/server`, `packages/web`) run `"test": "pek test"`, `pek test library/<name>` runs that library's Node, server-related, and web-related test slices, and bare `pek test` inside `library/*` exits with status 2.
- Added `test/testing.ts` (`<Domain>TestModule`) to all 27 libraries and `packages/desktop`, `test/web-testing.ts` (`<Domain>WebTestModule`) to the 14 libraries with web modules, `packages/server/test/testing.ts` (`ServerTestMain`), and `packages/web/test/testing.ts` (`WebTestMain`), wired in topological order with cross-library edge replacements owned by their respective libraries (`AuthTestModule`, `PlatformTestModule`, `PluginTestModule`, `MessagingTestModule`).
- Replaced the manual workspace alias list in `packages/server/vitest.config.ts` with `serverWorkspaceAliases()` and deduplicated shared edge utilities across library and server test helpers while keeping existing integration and unit test files unchanged.
- Registered `packages/testing` in the Harness Map and updated `packages/docs/map/budgets.json` (`packages` limit 16 to 17).
- Updated `library/toolchain/test/penguin-kit.test.ts` to expect the new `test` subcommand alongside `build`, `size`, and `docs`.
