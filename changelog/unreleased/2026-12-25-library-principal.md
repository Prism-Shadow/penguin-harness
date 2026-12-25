# Extract user identity contracts and repository into library/principal

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `library/principal`, `library/auth`, `server`
- **PR:** [#2499](https://github.com/Prism-Shadow/penguin-harness/pull/2499)

[中文版](2026-12-25-library-principal.zh.md)

Extracted the durable user directory contract (`Users`), SQLite repository (`UsersRepo`, `UserRow`), and public user view projection (`UserInfo`, `toUserInfo`) from `@prismshadow/penguin-library-auth` into a dedicated `@prismshadow/penguin-library-principal` package over `@prismshadow/penguin-library-db`. Updated workspace consumers, `tsconfig` path aliases, and server Vitest aliases to import user identity symbols from `@prismshadow/penguin-library-principal`.

## Details

- Added `library/principal` exporting `Users`, `UsersRepo`, `UserRow`, `UserInfo`, and `toUserInfo` from its root entry, with production dependencies restricted to `@prismshadow/penguin-core` and `@prismshadow/penguin-library-db`.
- Removed `Users`, `UserInfo`, `toUserInfo`, `library/auth/src/repos/users.ts`, and the `./repos/users` subpath export from `@prismshadow/penguin-library-auth`, and switched auth services, routes, middleware, and CLI tools to import them from `@prismshadow/penguin-library-principal`.
- Migrated all remaining imports across `library/http`, `library/plugin`, `library/project`, `library/organization`, `library/agent`, `library/setting`, `library/platform`, `packages/server`, and `plugins/browser-automation`, keeping `@prismshadow/penguin-server/api` (`UserInfo`), `@prismshadow/penguin-server/plugin` (`Users`), and the `penguin#Users` DI interface key intact.
