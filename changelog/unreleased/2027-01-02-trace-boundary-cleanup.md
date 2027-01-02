# Move harness history to setting and clean trace boundaries

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `trace`, `setting`, `session`, `machine`, `server`
- **PR:** [#2651](https://github.com/Prism-Shadow/penguin-harness/pull/2651)

[中文版](2027-01-02-trace-boundary-cleanup.zh.md)

Moved `HarnessHistoryStore` and its ports from `@prismshadow/penguin-library-trace` to `@prismshadow/penguin-library-setting`, removed re-export shims and dead imports in `library/trace`, broke the `SessionCategory` re-export loop in `library/session`, and switched `library/trace/src/web` type imports off `@prismshadow/penguin-server/api`.

## Details

- Moved `library/trace/src/harness-history.ts` and the four `HarnessHistory*` ports plus `HarnessTable` into `library/setting/src/harness-history.ts` (`@prismshadow/penguin-library-setting/harness-history`), keeping the `HarnessHistoryStoreImpl` component name and `HarnessHistoryIface` contract intact. Updated `library/setting/src/version-routes.ts`, `packages/server/src/platform.ts`, and `packages/server/src/services/harness-history.ts` to import from the new subpath, moved the `@prismshadow/penguin-library-log` dependency from `library/trace` to `library/setting`, and narrowed `library/trace/src/index.ts` to explicitly export `TracePaths` and `TracePricing`.
- Removed the forwarding shims `library/trace/src/listing.ts`, `library/trace/src/session-id.ts`, and `library/trace/src/titles.ts` along with their subpath exports, and updated callers in `library/machine`, `library/platform`, and `library/trace` to import directly from `@prismshadow/penguin-library-session`. Updated `library/session/src/listing.ts` and `library/session/src/archived-sessions-service.ts` to import `SessionCategory` from `./contract.js`.
- Switched all `@prismshadow/penguin-server/api` type imports in `library/trace/src/web/traces` and `library/trace/src/web/test` to `@prismshadow/penguin-library-trace/types` and `@prismshadow/penguin-library-session/contract`.
- Removed unused value imports (`finalizeScan`, `TraceIndexService`, `TraceIndexRepo`, `TraceDockPanel`) across `library/trace/src` and deleted the unreferenced `library/trace/src/web/traces/trace-dock-panel.tsx`.
