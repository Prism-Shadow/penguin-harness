# 向后兼容

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `library/setting`, `library/http`, `server`

[English](2026-12-25-backward-compatibility.md)

为统一 `Config`（`penguin#Config`）契约与跨代 HMR 热推送保留的限时向后兼容桥接项。

## `Config` 上的旧版平铺兼容字段（`COMPAT(0.3.0)`）

`Config`（`library/setting/src/config-service.ts`，接口键 `penguin#Config`）以只读 `COMPAT(0.3.0)` getter 保留了全部旧版 `ServerConfig` 平铺属性（`root`、`host`、`port`、`devAppPort`、`dbPath`、`webDist`、`previewOrigin`、`penguinGoOrigin`、`modelscopeBridgeUrl`、`seedAdminPassword`、`authSessionTtlMs`、`authSessionRenewMs`、`desktopToken`、`acceptOwnOrigin`、`portFile`、`trustProxy`、`pluginMarketUrl`、`cliEntry`、`cliLaunch`），并代理至 `BootstrapConfig` 与 `ConfigService` 的类型化方法，使所有既有模块与依赖 `penguin#Config` 的外部插件无需破坏性迁移即可继续工作。待剩余 `penguin#Config` 消费方迁移至类型化方法（`getBootstrap()`、`getAuthConfig()`、`getPreviewOrigin()`、`getPenguinGoOrigin()`、`getModelScopeBridgeUrl()`、`getPluginMarketUrl()`）后，设置域与服务端维护者（`library/setting`、`packages/server`）于 v0.3.0 移除上述 `COMPAT(0.3.0)` 属性。

## 运行时 `platform.config` 结构与 `ConfigService` 回退读取

`packages/server/src/hmr/capabilities.ts` 继续由运行时在 `platform.config`（`HMR_INTERFACES.config`）上发布 12 字段的 `ServerConfig` / `BootstrapConfig` 对象，并为已迁移配置项（`previewOrigin`、`penguinGoOrigin`、`modelscopeBridgeUrl`、`desktopToken`、`acceptOwnOrigin`、`pluginMarketUrl`）填充默认值；同时 `ConfigService`（`library/setting/src/config-service.ts`）在 `server_settings` 未设置显式覆盖时回退读取这些运行时字段。这使得新推送的平台层可在旧运行时上启动，旧平台层回滚至新运行时时也不会因结构握手失败而拒绝启动。待 1.0 不再支持与 `ConfigService` 之前运行时的跨代 HMR 兼容后，设置域与服务端维护者（`library/setting`、`packages/server`）移除上述已废弃的 `HMR_INTERFACES.config` 字段与 `ConfigService` 回退逻辑。
