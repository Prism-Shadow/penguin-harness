# Move AppEnv & Amr to library/auth, purify library/http, and drop AppEnv.sessionVia

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/http`, `library/auth`, `library/setting`, `library/plugin`, `library/workspace`, `library/session`, `library/organization`, `library/messaging`, `library/model`, `library/observability`, `library/trace`, `library/workbench`, `server`, `plugins/browser-automation`, `plugins/storage`
- **PR:** [#2638](https://github.com/Prism-Shadow/penguin-harness/pull/2638)

[中文](2027-01-02-http-auth-cycle-and-amr.zh.md)

Broke the `@prismshadow/penguin-library-http` <-> `@prismshadow/penguin-library-auth` circular dependency by moving `AppEnv`, `AuthContext`, and a new immutable deeply-frozen `Amr` value object into `library/auth`, leaving `library/http` as pure HTTP plumbing with zero auth or principal dependencies, and retiring `sessionVia` from typed Hono `AppEnv`.

## Details

- Added `Amr` (`library/auth/src/amr.ts`, exported from `@prismshadow/penguin-library-auth/amr`, `@prismshadow/penguin-library-auth/app-env`, `@prismshadow/penguin-library-auth`, and `@prismshadow/penguin-server/plugin`): validates AMR tags against PenguinHarness's identifier grammar and exclusive host session-origin policy (`token`, `remote`, `desktop`, `setup`) layered on RFC 8176, deeply freezes instances and value arrays, and interns cached small canonical tag sets per module instance.
- Moved `AppEnv` into `library/auth/src/app-env.ts` beside `AuthContext` and `Amr`, keeping `AuthContext.amr` as a frozen `readonly string[]`, adding optional `amr?: Amr` beside optional `authContext?: AuthContext` on `AppEnv`, and removing `sessionVia` from typed `AppEnv`.
- Made `library/http` middlewares/helpers (`jsonCompression`, `jsonValidators`, `attributedProjectId`) generic over Hono `Env` and removed `@prismshadow/penguin-library-auth` and `@prismshadow/penguin-library-principal` from `library/http/package.json`.
- Enforced mutually exclusive host session origins and rejected Bearer-only `token` in `AuthSessionsRepo` (rejected on issue, fail-closed on tampered database rows and in `sessionIsLive`).
- Migrated backend routes, middlewares, `requireHuman`, and built-in plugins from `c.var.sessionVia` to fail-closed `c.var.amr` / `resolveRequestAmr(c.var)` checks (`.isToken`, `.isDesktop`, `.isSetup`, `.isHuman`).
- Kept `SessionVia` in the `Auth` and WebSocket `UpgradeCaller` contracts (and `GET /api/me` wire projection via `projectSessionVia`).

## Compatibility

- **Source-level breaking change**: removing `sessionVia` from typed `AppEnv["Variables"]` and moving `AppEnv` from `@prismshadow/penguin-library-http/app-env` to `@prismshadow/penguin-library-auth/app-env` updates TypeScript import sites; migrate to `@prismshadow/penguin-library-auth/app-env` and read `c.var.amr` (or `resolveRequestAmr(c.var)`).
- `AuthContext.amr` keeps its `readonly string[]` ABI shape (now frozen at runtime along with the enclosing `AuthContext` and `user`), so `src/ifaces.json` is unchanged and deployed plugin bundles calling `.includes()` or serializing `authContext` continue working unchanged.
- Both `authMiddleware` and socket `fetchAs` continue populating `sessionVia` at runtime on the Hono context as a compatibility fallback so pre-existing third-party plugin bundles whose inlined `requireHuman` or handlers read `c.var.sessionVia` keep their existing behavior until rebuilt.
- **Cross-bundle plugin guidance**: `Amr` interning is module-local and bounded (at most 8 tags, 128 key characters, and 256 cached entries), so identity (`===`) is guaranteed only for cached sets within one module evaluation. Bundled plugins should read AMR through `resolveRequestAmr(c.var)` (which also falls back to `authContext.amr` on hosts without `c.var.amr`) and check predicate getters (`.isToken`, `.isHuman`, `.isDesktop`, `.isSetup`, `.has(...)`) rather than comparing `===` against another bundle's `Amr` constants.
