# Backward compatibility

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `library/setting`, `server`

[Chinese](2026-12-25-backward-compatibility.zh.md)

Time-limited compatibility bridge retained through 0.x until 1.0 so cross-generation HMR pushes and rollbacks continue to pass the runtime-to-platform handshake.

## Runtime `platform.config` shape and `ConfigService` fallback

`packages/server/src/hmr/capabilities.ts` kept publishing the 12-field `platform.config` (`HMR_INTERFACES.config`) object from the runtime (`ServerConfig`) with default values populated for migrated settings (`previewOrigin`, `penguinGoOrigin`, `modelscopeBridgeUrl`, `desktopToken`, `acceptOwnOrigin`, `pluginMarketUrl`), and `ConfigService` (`library/setting/src/config-service.ts`) fell back to those runtime fields when `server_settings` contained no explicit override. This allows a pushed platform generation to boot on an older runtime and an older platform generation to roll back onto a newer runtime without failing the structural handshake. Setting and server maintainers (`library/setting`, `packages/server`) remove the deprecated `HMR_INTERFACES.config` fields and `ConfigService` fallbacks at 1.0 once cross-generation HMR compatibility with pre-`ConfigService` runtimes is dropped.
