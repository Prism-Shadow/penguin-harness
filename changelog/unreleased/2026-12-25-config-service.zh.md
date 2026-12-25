# Scope 驱动的 Config 服务、跨进程文件锁 ConfigFile 与服务端环境变量清理

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `library/setting`, `library/http`, `server`, `cli`, `desktop`
- **Breaking:** yes — 移除了旧版服务端配置环境变量；启动时检测到任何已移除的 `PENGUIN_*` 或 `MODELSCOPE_BRIDGE_URL` 环境变量将报错退出。

[English](2026-12-25-config-service.md)

在 `@prismshadow/penguin-library-setting` 中引入了领域无关、由 Scope 路径驱动的统一 `Config`（`ConfigService`）接口以及具备操作系统级跨进程文件锁的 `ConfigFile` / `TomlConfigFile` / `YamlConfigFile` 抽象，将各业务域的规范配置文件挂载到对应 Scope 路径，并将服务端环境变量收敛至核心引导集合。

## 细节

- 新增实现 `ConfigBackend` 的 `ConfigFile`、`TomlConfigFile` 与 `YamlConfigFile`（`@prismshadow/penguin-library-setting/config-file`），提供按规范化路径索引的进程内 FIFO 串行队列、基于 `fs-native-extensions`（`waitForLock` / `unlock`）在 `<root>/.locks/<hash>.lock` 上的操作系统级跨进程排他文件锁、基于 `stat` 缓存的同步读取、同目录原子临时文件替换与针对外部编辑器的 SHA-256 CAS 重试、损坏文件 fail-closed、未知段与 YAML 注释保留、含密钥文件 `0600` 权限控制及异常隔离的 watcher。
- 配置文件路径所有权留在各自业务域内（`library/project` 提供 `projectConfigFile` / `projectScope`，`library/agent` 提供 `agentConfigFile` / `agentVaultConfigFile` / `agentScope`），将 `.project_config.toml`、`system_config.yaml` 和 `.vault.toml` 的读写切换至 `TomlConfigFile` 与 `YamlConfigFile`，并将 `["projects", projectId]` 与 `["projects", projectId, "agents", agentId]` 挂载到 `Config`。
- 将 `library/http/src/host-ports.ts` 中的运行时宿主端口接口更名为 `BootstrapConfig`，由 `@prismshadow/penguin-library-setting` 中的 `Config`（`ConfigService`）承接 `penguin#Config`，对外提供统一的领域无关原语（`get`、`inspect`、`update`、`at`、`mount`、`onDidChange`），并以 `COMPAT(0.3.0)` getter 保留旧版平铺 `ServerConfig` 兼容字段。
- 将 `AuthServiceProvider`、`UpdateCheckService`、`PluginMarketRoutes`、`PlatformAuthProvider`、`ModelScopeAuthProvider`、`MeRoutes`、`SessionApiRoutes` 与 `app.ts` 迁移为经由 `Config.get(key)` 读取各自域的配置项。
- 在 `packages/server`、`packages/cli`、`packages/desktop`、`library/machine`、`Dockerfile`、`docker/compose.yaml` 以及独立发行启动脚本（`scripts/launchers/penguin` 与 `scripts/launchers/penguin.cmd`）中接入启动期旧环境变量校验（`assertNoRemovedServerEnv`）与 CLI 参数解析（`--host`、`--port`、`--web-dist`、`--dev-app-port`、`--profile`、`--machine`）。
- 保留 4 个核心服务端环境变量（`PENGUIN_HOME`、`PENGUIN_TRUST_PROXY`、`PENGUIN_SEED_ADMIN_PASSWORD`、`PENGUIN_CLI_ENTRY`）以及 3 个暂缓清理并标记 `TODO(env-cleanup)` 的内部进程通信变量（`PENGUIN_PORT_FILE`、`PENGUIN_SUPERVISED`、`PENGUIN_SERVE_CHILD`）。
- 更新 `library/toolchain/src/gen-ifaces/type-projector.ts`，按设备号与 inode 对 pnpm 硬链接的工作区声明文件去重。

## 兼容性

设置任何已移除的服务端配置环境变量（`PENGUIN_WEB_DB`、`PENGUIN_WEB_DIST`、`PENGUIN_DEV_APP_PORT`、`PENGUIN_PREVIEW_ORIGIN`、`PENGUIN_GO_ORIGIN`、`MODELSCOPE_BRIDGE_URL`、`PENGUIN_ACCEPT_OWN_ORIGIN`、`PENGUIN_PLUGIN_MARKET`、`PENGUIN_UPDATE_CHECK`、`PENGUIN_PROFILE`、`PENGUIN_MACHINE_HOME`、`PENGUIN_ALLOW_CORE_BOOT` 或 `PENGUIN_MACHINE`）时，服务端会在绑定端口前打印指向替代方案的错误提示并以退出码 `1` 退出。通用环境变量 `HOST` 与 `PORT` 不再被服务端或 CLI 读取，且不会触发报错。

迁移步骤：

- 将 `HOST`、`PORT`、`PENGUIN_WEB_DIST`、`PENGUIN_DEV_APP_PORT`、`PENGUIN_PROFILE` 与 `PENGUIN_MACHINE` 改为对应的 CLI 参数（`--host`、`--port`、`--web-dist`、`--dev-app-port`、`--profile`、`--machine`）。
- 将 `PENGUIN_PREVIEW_ORIGIN`、`PENGUIN_GO_ORIGIN`、`MODELSCOPE_BRIDGE_URL`、`PENGUIN_PLUGIN_MARKET` 与 `PENGUIN_UPDATE_CHECK` 改为对应的 `server_settings` 配置项（`preview_origin`、`penguin_go_origin`、`modelscope_bridge_url`、`plugin_market_url`、`update_check_enabled`）。
- 移除 `PENGUIN_WEB_DB`（数据库路径固定为 `<PENGUIN_HOME>/web.db`）、`PENGUIN_MACHINE_HOME`（固定为 `~/.penguin/machine`）、`PENGUIN_ACCEPT_OWN_ORIGIN`（反向代理部署使用 `PENGUIN_TRUST_PROXY=1`）以及 `PENGUIN_ALLOW_CORE_BOOT`。
