# Split Admin orchestration and LiveStreamRegistry out of library/auth

- **Date:** 2026-12-27
- **Type:** refactor
- **Scope:** `library/principal`, `library/auth`, `library/trace`, `server`
- **PR:** [#2544](https://github.com/Prism-Shadow/penguin-harness/pull/2544)

[中文版](2026-12-27-principal-split-admin.zh.md)

Moved the `Admin` user-management contract and `ADMIN_USER_ID` into `@prismshadow/penguin-library-principal`, moved cross-domain `AdminService` orchestration and `/api/admin/users` routes to `@prismshadow/penguin-server`, and moved `LiveStreamRegistry` into `@prismshadow/penguin-library-trace` beside `LiveStreams`. Removed `@prismshadow/penguin-library-trace` from `@prismshadow/penguin-library-auth` dependencies and cleared all `library/project` and `library/trace` references from `library/auth`.

## Details

- Added `Admin` (`@Interface()`) and `ADMIN_USER_ID` to `library/principal` root exports (keeping the `penguin#Admin` DI interface key intact) and re-exported `ADMIN_USER_ID` from `@prismshadow/penguin-library-auth/service` for compatibility.
- Moved `AdminService` to `packages/server/src/services/admin-service.ts`, inlined the `/api/admin/users` route handlers into `packages/server/src/http/routes/admin.ts`, and moved the admin user wire DTOs (`AdminUsersResponse`, `AdminUserCreateRequest`, `AdminUserCreateResponse`, `AdminPasswordResetRequest`) into `packages/server/src/api/types.ts`.
- Moved `LiveStreamRegistry` from `library/auth/src/live-streams.ts` into `library/trace/src/history-stream.ts` beside `LiveStreams`, migrated `LiveStreamRegistry` unit tests to `library/trace/test/live-streams.test.ts`, and updated `packages/server` imports to `@prismshadow/penguin-library-trace/history-stream` while keeping `LiveStreams` exported from `IdentityModule`.
- Removed `./admin-routes`, `./admin-service`, and `./live-streams` subpaths along with the `@prismshadow/penguin-library-trace` dependency from `library/auth/package.json`, simplified `library/auth/test/standalone-app.ts` and `library/auth/vitest.config.ts` to drop test-only `project` and `scope` wiring, kept `sessionIsLive` tests in `library/auth/test/session-is-live.test.ts`, and moved the `/api/admin/users` avatar-omission assertion to `packages/server/test/admin-users.test.ts`.
