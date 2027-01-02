# Extract hard-embedded library/rescue and clean trace boundaries

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `rescue`, `trace`, `setting`, `server`, `web`
- **PR:** [#2651](https://github.com/Prism-Shadow/penguin-harness/pull/2651)

[中文版](2027-01-02-trace-boundary-cleanup.zh.md)

Extracted the non-plugin, hard-embedded `@prismshadow/penguin-library-rescue` package for `HarnessHistoryStore` and the Web App's out-of-tree rescue surface, removed re-export shims and dead imports in `library/trace`, broke the `SessionCategory` re-export loop in `library/session`, and switched `library/trace/src/web` type imports off `@prismshadow/penguin-server/api`.

## Details

- Added `library/rescue` (`@prismshadow/penguin-library-rescue`), a non-plugin library compiled directly into `packages/server` and `packages/web`. Moved `library/trace/src/harness-history.ts` and its five `HarnessHistory*` ports plus `HarnessTable` into `library/rescue/src/harness-history.ts`, preserving the `HarnessHistoryStoreImpl` component name and `HarnessHistoryIface` contract. Updated `library/setting/src/version-routes.ts`, `packages/server/src/platform.ts`, and `packages/server/src/services/harness-history.ts` to import from `@prismshadow/penguin-library-rescue`, moved `@prismshadow/penguin-library-log` from `library/trace` to `library/rescue`, and narrowed `library/trace/src/index.ts` to explicitly export `TracePaths` and `TracePricing`.
- Moved `packages/web/src/rescue` (`error-boundary.tsx`, `safe-mode.ts`, `safe-mode-marker.tsx`, `module-tree-view.tsx`, `harness-history-overlay.tsx`, `rescue-panel.tsx`, `palette.tsx`) into `library/rescue/src/web`, added browser-safe rescue DTO types in `library/rescue/src/types.ts`, and wired `packages/web` and `packages/ui-gallery` to hard-embed `@prismshadow/penguin-library-rescue/web` directly outside the plugin tree.
- Removed the forwarding shims `library/trace/src/listing.ts`, `library/trace/src/session-id.ts`, and `library/trace/src/titles.ts` along with their subpath exports, and updated callers in `library/machine`, `library/platform`, and `library/trace` to import directly from `@prismshadow/penguin-library-session`. Updated `library/session/src/listing.ts` and `library/session/src/archived-sessions-service.ts` to import `SessionCategory` from `./contract.js`.
- Switched all `@prismshadow/penguin-server/api` type imports in `library/trace/src/web/traces` and `library/trace/src/web/test` to `@prismshadow/penguin-library-trace/types` and `@prismshadow/penguin-library-session/contract`.
- Removed unused value imports (`finalizeScan`, `TraceIndexService`, `TraceIndexRepo`, `TraceDockPanel`) across `library/trace/src` and deleted the unreferenced `library/trace/src/web/traces/trace-dock-panel.tsx`.
