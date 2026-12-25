# 向后兼容

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `library/setting`, `server`

[English](2026-12-25-backward-compatibility.md)

在 0.x 期间保留至 1.0 的限时向后兼容桥接项，确保跨代 HMR 热推送与回滚继续通过运行时到平台层的接口握手。

## 运行时 `platform.config` 结构与 `ConfigService` 回退读取

`packages/server/src/hmr/capabilities.ts` 继续由运行时在 `platform.config`（`HMR_INTERFACES.config`）上发布 12 字段的 `ServerConfig` 对象，并为已迁移配置项（`previewOrigin`、`penguinGoOrigin`、`modelscopeBridgeUrl`、`desktopToken`、`acceptOwnOrigin`、`pluginMarketUrl`）填充默认值；同时 `ConfigService`（`library/setting/src/config-service.ts`）在 `server_settings` 未设置显式覆盖时回退读取这些运行时字段。这使得新推送的平台层可在旧运行时上启动，旧平台层回滚至新运行时时也不会因结构握手失败而拒绝启动。待 1.0 不再支持与 `ConfigService` 之前运行时的跨代 HMR 兼容后，设置域与服务端维护者（`library/setting`、`packages/server`）移除上述已废弃的 `HMR_INTERFACES.config` 字段与 `ConfigService` 回退逻辑。
