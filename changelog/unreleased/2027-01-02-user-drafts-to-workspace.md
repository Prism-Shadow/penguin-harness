# Move UserDrafts store, schema, and routes from library/auth to library/workspace

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/workspace`, `library/auth`, `library/agent`, `library/session`, `library/project`, `library/organization`, `server`
- **PR:** [#2639](https://github.com/Prism-Shadow/penguin-harness/pull/2639)

[中文版](2027-01-02-user-drafts-to-workspace.zh.md)

Moved unsent draft persistence (`UserDraftsStore`, `UserDraftsRepo`, `user_drafts` DDL, and `GET|PATCH /api/me/drafts`) out of `@prismshadow/penguin-library-auth` into `@prismshadow/penguin-library-workspace`, and removed `UserDraftsRepo`'s reverse SQL query against `library/session`'s `sessions` table.

## Details

- Added `UserDraftsStore` (`src/user-drafts-store.ts`), `UserDraftsRepo` (`src/repos/user-drafts.ts`), `WORKSPACE_SCHEMA` / `WorkspaceSchema` (`src/schema.ts`), and `draftsRoutes` (`src/drafts-routes.ts`) to `@prismshadow/penguin-library-workspace`, registered via `WorkspaceSchema` and `UserDraftsModule`.
- Replaced `UserDraftsStore.deleteByAgent` and the cross-table `SELECT session_id FROM sessions` subquery with `deleteBySessions(sessionIds)` and `deleteByProject(projectId, sessionIds?)`, driven by `SessionIndex` in `library/agent` and `library/project`.
- Removed the undeclared `library/workspace` -> `library/auth` import of `DraftWrite` and updated all consumers and server DB tests to include `WORKSPACE_SCHEMA`.
