# Scope-driven Config service, OS-locked ConfigFile, and server env cleanup

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `library/setting`, `library/http`, `server`, `cli`, `desktop`
- **Breaking:** yes — Removed legacy server configuration environment variables; server startup exits with an error when any removed `PENGUIN_*` or `MODELSCOPE_BRIDGE_URL` variable is set.

[Chinese](2026-12-25-config-service.zh.md)

Replaced flat runtime config reads with a domain-agnostic, Scope-driven `Config` (`ConfigService`) interface and OS-locked `ConfigFile` / `TomlConfigFile` / `YamlConfigFile` abstractions in `@prismshadow/penguin-library-setting`, mounted canonical domain config files onto Scope paths, and reduced server environment variables to the core bootstrap set.

## Details

- Added `ConfigFile`, `TomlConfigFile`, and `YamlConfigFile` (`@prismshadow/penguin-library-setting/config-file`) implementing `ConfigBackend` with canonical-path in-process FIFO serialization, OS-level cross-process exclusive file locking via `fs-native-extensions` (`waitForLock` / `unlock`) on dedicated `<root>/.locks/<hash>.lock` files, stat-cached synchronous reads, same-directory atomic temp-file writes with SHA-256 compare-and-swap retries against external editors, fail-closed corruption handling, unknown-section and YAML-comment preservation, mode `0600` on secret-bearing files, and error-isolated watchers.
- Kept file path ownership inside each domain (`projectConfigFile` / `projectScope` in `library/project`, `agentConfigFile` / `agentVaultConfigFile` / `agentScope` in `library/agent`), routed `.project_config.toml`, `system_config.yaml`, and `.vault.toml` updates through `TomlConfigFile` and `YamlConfigFile`, and mounted `["projects", projectId]` and `["projects", projectId, "agents", agentId]` onto `Config`.
- Renamed the runtime host-port interface in `library/http/src/host-ports.ts` to `BootstrapConfig`, promoted `Config` (`ConfigService`, `@prismshadow/penguin-library-setting/config-service`) to own `penguin#Config` with uniform Scope-driven primitives (`get`, `inspect`, `update`, `at`, `mount`, `onDidChange`), and retained legacy flat `ServerConfig` properties as `COMPAT(0.3.0)` getters.
- Migrated `AuthServiceProvider`, `UpdateCheckService`, `PluginMarketRoutes`, `PlatformAuthProvider`, `ModelScopeAuthProvider`, `MeRoutes`, `SessionApiRoutes`, and `app.ts` to read their own configuration keys through `Config.get(key)`.
- Added server startup validation (`assertNoRemovedServerEnv`) and CLI flag parsing (`--host`, `--port`, `--web-dist`, `--dev-app-port`, `--profile`, `--machine`) across `packages/server`, `packages/cli`, `packages/desktop`, `library/machine`, `Dockerfile`, `docker/compose.yaml`, and standalone release launchers (`scripts/launchers/penguin` and `scripts/launchers/penguin.cmd`).
- Retained the four core server environment variables (`PENGUIN_HOME`, `PENGUIN_TRUST_PROXY`, `PENGUIN_SEED_ADMIN_PASSWORD`, `PENGUIN_CLI_ENTRY`) and three deferred internal IPC variables marked with `TODO(env-cleanup)` (`PENGUIN_PORT_FILE`, `PENGUIN_SUPERVISED`, `PENGUIN_SERVE_CHILD`).
- Updated `library/toolchain/src/gen-ifaces/type-projector.ts` to deduplicate pnpm hardlinked workspace declaration files by device and inode.

## Compatibility

Setting any removed server configuration variable (`PENGUIN_WEB_DB`, `PENGUIN_WEB_DIST`, `PENGUIN_DEV_APP_PORT`, `PENGUIN_PREVIEW_ORIGIN`, `PENGUIN_GO_ORIGIN`, `MODELSCOPE_BRIDGE_URL`, `PENGUIN_ACCEPT_OWN_ORIGIN`, `PENGUIN_PLUGIN_MARKET`, `PENGUIN_UPDATE_CHECK`, `PENGUIN_PROFILE`, `PENGUIN_MACHINE_HOME`, `PENGUIN_ALLOW_CORE_BOOT`, or `PENGUIN_MACHINE`) now causes the server to print an error message naming the replacement and exit with code `1` before binding a port. Generic `HOST` and `PORT` environment variables are no longer read by the server or CLI and do not trigger an error.

Migration steps:

- Replace `HOST`, `PORT`, `PENGUIN_WEB_DIST`, `PENGUIN_DEV_APP_PORT`, `PENGUIN_PROFILE`, and `PENGUIN_MACHINE` with CLI flags (`--host`, `--port`, `--web-dist`, `--dev-app-port`, `--profile`, `--machine`).
- Replace `PENGUIN_PREVIEW_ORIGIN`, `PENGUIN_GO_ORIGIN`, `MODELSCOPE_BRIDGE_URL`, `PENGUIN_PLUGIN_MARKET`, and `PENGUIN_UPDATE_CHECK` with their corresponding `server_settings` entries (`preview_origin`, `penguin_go_origin`, `modelscope_bridge_url`, `plugin_market_url`, `update_check_enabled`).
- Remove `PENGUIN_WEB_DB` (the database path is fixed at `<PENGUIN_HOME>/web.db`), `PENGUIN_MACHINE_HOME` (fixed at `~/.penguin/machine`), `PENGUIN_ACCEPT_OWN_ORIGIN` (use `PENGUIN_TRUST_PROXY=1`), and `PENGUIN_ALLOW_CORE_BOOT`.
