# Unified ConfigService and server environment variable cleanup

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `library/setting`, `server`, `cli`, `desktop`, `library/project`
- **Breaking:** yes — Removed legacy server configuration environment variables; server startup exits with an error when any removed `PENGUIN_*` or `MODELSCOPE_BRIDGE_URL` variable is set.

[Chinese](2026-12-25-config-service.zh.md)

Added a unified `ConfigService` (`ConfigStore`) and `ConfigFileCoordinator` in `@prismshadow/penguin-library-setting`, routed canonical scoped configuration file writes through one per-file serialized coordinator, and reduced server environment variables to the core bootstrap set.

## Details

- Added `ConfigFileCoordinator` (`@prismshadow/penguin-library-setting/config-file-coordinator`) to serialize in-process read-modify-write mutations per canonicalized path, enforce cross-process atomic temp-file writes with content-hash compare-and-swap retries, fail closed on corrupt TOML/YAML, preserve unknown sections and YAML comments, apply mode `0600` on secret-bearing files (`.project_config.toml` and `.vault.toml`), and isolate post-commit watcher errors.
- Routed `.project_config.toml`, `system_config.yaml`, and `.vault.toml` updates in `library/project`, `library/plugin`, and `library/agent` through `sharedConfigFileCoordinator(root)`.
- Added `ConfigStore` and `ConfigService` (`@prismshadow/penguin-library-setting/config-service`) as a sibling module in `@prismshadow/penguin-library-setting` and migrated `AuthServiceProvider`, `UpdateCheckService`, `PluginMarketRoutes`, `PlatformAuthProvider`, `ModelScopeAuthProvider`, `MeRoutes`, `SessionApiRoutes`, and `app.ts` to read server configuration through `ConfigStore`.
- Added server startup validation (`assertNoRemovedServerEnv`) and CLI flag parsing (`--host`, `--port`, `--web-dist`, `--dev-app-port`, `--profile`, `--machine`) across `packages/server`, `packages/cli`, `packages/desktop`, `library/machine`, `Dockerfile`, `docker/compose.yaml`, and standalone release launchers (`scripts/launchers/penguin` and `scripts/launchers/penguin.cmd`).
- Retained the four core server environment variables (`PENGUIN_HOME`, `PENGUIN_TRUST_PROXY`, `PENGUIN_SEED_ADMIN_PASSWORD`, `PENGUIN_CLI_ENTRY`) and three deferred internal IPC variables marked with `TODO(env-cleanup)` (`PENGUIN_PORT_FILE`, `PENGUIN_SUPERVISED`, `PENGUIN_SERVE_CHILD`).
- Updated `library/toolchain/src/gen-ifaces/type-projector.ts` to deduplicate pnpm hardlinked workspace declaration files by device and inode.

## Compatibility

Setting any removed server configuration variable (`PENGUIN_WEB_DB`, `PENGUIN_WEB_DIST`, `PENGUIN_DEV_APP_PORT`, `PENGUIN_PREVIEW_ORIGIN`, `PENGUIN_GO_ORIGIN`, `MODELSCOPE_BRIDGE_URL`, `PENGUIN_ACCEPT_OWN_ORIGIN`, `PENGUIN_PLUGIN_MARKET`, `PENGUIN_UPDATE_CHECK`, `PENGUIN_PROFILE`, `PENGUIN_MACHINE_HOME`, `PENGUIN_ALLOW_CORE_BOOT`, or `PENGUIN_MACHINE`) now causes the server to print an error message naming the replacement and exit with code `1` before binding a port. Generic `HOST` and `PORT` environment variables are no longer read by the server or CLI and do not trigger an error.

Migration steps:

- Replace `HOST`, `PORT`, `PENGUIN_WEB_DIST`, `PENGUIN_DEV_APP_PORT`, `PENGUIN_PROFILE`, and `PENGUIN_MACHINE` with CLI flags (`--host`, `--port`, `--web-dist`, `--dev-app-port`, `--profile`, `--machine`).
- Replace `PENGUIN_PREVIEW_ORIGIN`, `PENGUIN_GO_ORIGIN`, `MODELSCOPE_BRIDGE_URL`, `PENGUIN_PLUGIN_MARKET`, and `PENGUIN_UPDATE_CHECK` with their corresponding `server_settings` entries (`preview_origin`, `penguin_go_origin`, `modelscope_bridge_url`, `plugin_market_url`, `update_check_enabled`).
- Remove `PENGUIN_WEB_DB` (the database path is fixed at `<PENGUIN_HOME>/web.db`), `PENGUIN_MACHINE_HOME` (fixed at `~/.penguin/machine`), `PENGUIN_ACCEPT_OWN_ORIGIN` (use `PENGUIN_TRUST_PROXY=1`), and `PENGUIN_ALLOW_CORE_BOOT`.
