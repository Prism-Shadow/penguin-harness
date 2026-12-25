# Backward compatibility

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `library/setting`, `library/http`, `server`

[Chinese](2026-12-25-backward-compatibility.zh.md)

Time-limited compatibility bridges carried for unified `Config` (`penguin#Config`) and cross-generation HMR pushes.

## Legacy flat fields on `Config` (`COMPAT(0.3.0)`)

`Config` (`library/setting/src/config-service.ts`, `penguin#Config`) kept all legacy flat `ServerConfig` properties (`root`, `host`, `port`, `devAppPort`, `dbPath`, `webDist`, `previewOrigin`, `penguinGoOrigin`, `modelscopeBridgeUrl`, `seedAdminPassword`, `authSessionTtlMs`, `authSessionRenewMs`, `desktopToken`, `acceptOwnOrigin`, `portFile`, `trustProxy`, `pluginMarketUrl`, `cliEntry`, `cliLaunch`) as read-only `COMPAT(0.3.0)` getters delegating to `BootstrapConfig` and `ConfigService` typed accessors so existing modules and external plugins consuming `penguin#Config` continue working without breaking changes. Setting and server maintainers (`library/setting`, `packages/server`) remove these `COMPAT(0.3.0)` properties in v0.3.0 once all remaining `penguin#Config` consumers migrate to the typed methods (`getBootstrap()`, `getAuthConfig()`, `getPreviewOrigin()`, `getPenguinGoOrigin()`, `getModelScopeBridgeUrl()`, `getPluginMarketUrl()`).

## Runtime `platform.config` shape and `ConfigService` fallback

`packages/server/src/hmr/capabilities.ts` kept publishing the 12-field `platform.config` (`HMR_INTERFACES.config`) object from the runtime (`ServerConfig` / `BootstrapConfig`) with default values populated for migrated settings (`previewOrigin`, `penguinGoOrigin`, `modelscopeBridgeUrl`, `desktopToken`, `acceptOwnOrigin`, `pluginMarketUrl`), and `ConfigService` (`library/setting/src/config-service.ts`) fell back to those runtime fields when `server_settings` contained no explicit override. This allows a pushed platform generation to boot on an older runtime and an older platform generation to roll back onto a newer runtime without failing the structural handshake. Setting and server maintainers (`library/setting`, `packages/server`) remove the deprecated `HMR_INTERFACES.config` fields and `ConfigService` fallbacks at 1.0 once cross-generation HMR compatibility with pre-`ConfigService` runtimes is dropped.
