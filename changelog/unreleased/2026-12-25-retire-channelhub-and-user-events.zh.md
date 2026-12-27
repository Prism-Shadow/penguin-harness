# 退场 ChannelHub 与用户事件流上的域广播

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `http`, `platform`, `session`, `server`, `web`
- **PR:** [#2508](https://github.com/Prism-Shadow/penguin-harness/pull/2508)
- **Breaking:** yes — 移除服务端 `Channels`（`penguin#ChannelApi`）能力、`userChannelKey` 及前端 `SessionsModule.userEvents` 槽位；插件与领域改由 `liveEventStream` 与 `openEventStream` 持有各自的 SSE 路由。

[English](2026-12-25-retire-channelhub-and-user-events.md)

移除了 `ChannelHub`、`Channels` 能力、`userChannelKey` 以及共享用户事件流（`GET /api/events`）上的各类业务广播，将各类事件分别收归各自所属领域流或请求-响应读取路径，并将每 Session 直播流直接合入 `SessionManager`。

## 细节

- 在 `@prismshadow/penguin-library-http/event-stream` 新增 `liveEventStream`（并在 `@prismshadow/penguin-server/plugin` 导出 `liveEventStream`、`streamRevocation`、`Auth` 与 `LiveStreams`），使无状态 SSE 路由在 HTTP SSE 与 API WebSocket 双传输上统一复用心跳、会话吊销与逐拍权限复检。
- 将 `BuiltinBrowserServerEvent` 从 `Channels` 迁至插件自有的 `BrowserEventFeed` 及 `GET /api/builtin-browser/events`（通过 `host=1` 对 `builtin_browser_open` 单播、对 `builtin_browser_close` 仅面向宿主窗口广播），并将 `task-manager` 通知改为复用 `ProjectEvents`。
- 移除低频失效推送（`tool_bindings_changed`、`plugin_modules_changed`、`schedule_fired`、`schedule_queued`、`themes_changed`），并将 `machines_changed` 移至 `MachineEventAggregate`。
- 将 `CompanyServerEvent`（`org_*`）迁至 `GET /api/projects/:projectId/organizations/events`，将 workbench 生命周期事件（`workbench_*`）迁至 `GET /api/projects/:projectId/app-center/events`，并在 App Center 补齐重连重拉与远端机器按需订阅。
- 通过内部类 `SessionStreams` 将每 Session 直播状态（单调 `<epoch>-<seq>` 游标、10k/8MB 有界补发环及同生命周期的 `StreamImages`）直接合入 `SessionManager`，基于 `eventStream` 重写 `packages/server/src/http/sse.ts`，并将 `ChannelEvent` 重命名为 `SessionStreamEvent`。
- 以仅限服务端内部的 `HostEvents` / `HostNotifier`（仅承载 `web_updated` 与 `contributions_changed`）替换 `Channels` 与 `HMR_CHANNELS_RESOURCE_ID`，使 `GET /api/events` 直接基于 `liveEventStream` 组合 `ProjectEvents.subscribeUser` 与 `HostNotifier`，并移除已无贡献者的前端 `SessionsModule.userEvents` 槽位。

## 兼容性

- 原先 `@Use()` `Channels` 或调用 `userChannelKey` 的外部服务端插件，需改为使用 `ProjectEvents`（项目级会话列表投影）或通过 `liveEventStream` 暴露插件自有 SSE 路由，并在前端通过 `@prismshadow/penguin-web-plugin` 的 `openEventStream` 订阅。
- 原先向 `SessionsModule.userEvents`（`UserEventHandler`）贡献处理器的外部前端模块，需改用 `openEventStream` 订阅各自领域流，或改用 `subscribeUserEvents` 消费 `/api/events` 投影。
