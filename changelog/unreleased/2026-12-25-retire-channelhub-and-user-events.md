# Retire ChannelHub and domain broadcasts on the user event stream

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `http`, `platform`, `session`, `server`, `web`
- **PR:** [#2508](https://github.com/Prism-Shadow/penguin-harness/pull/2508)
- **Breaking:** yes — removed the `Channels` (`penguin#ChannelApi`) server capability, `userChannelKey`, and the `SessionsModule.userEvents` web slot; plugins and domains own their SSE routes via `liveEventStream` and `openEventStream`.

[中文版](2026-12-25-retire-channelhub-and-user-events.zh.md)

Removed `ChannelHub`, the `Channels` capability, `userChannelKey`, and all domain-specific broadcasts from the shared user event stream (`GET /api/events`), moving each event family to its owning domain stream or request-response read path and folding per-Session live streaming directly into `SessionManager`.

## Details

- Added `liveEventStream` to `@prismshadow/penguin-library-http/event-stream` (and exposed it alongside `streamRevocation`, `Auth`, and `LiveStreams` on `@prismshadow/penguin-server/plugin`) so stateless SSE routes share heartbeat, session revocation, and per-beat authorization checks over both HTTP SSE and the API WebSocket.
- Moved `BuiltinBrowserServerEvent` off `Channels` into a plugin-owned `BrowserEventFeed` served at `GET /api/builtin-browser/events` (with `host=1` unicast for `builtin_browser_open` and host-only fanout for `builtin_browser_close`), and switched `task-manager` notifications to `ProjectEvents`.
- Dropped low-frequency invalidation pushes (`tool_bindings_changed`, `plugin_modules_changed`, `schedule_fired`, `schedule_queued`, `themes_changed`), and moved `machines_changed` onto `MachineEventAggregate`.
- Moved `CompanyServerEvent` (`org_*`) to `GET /api/projects/:projectId/organizations/events` and workbench lifecycle events (`workbench_*`) to `GET /api/projects/:projectId/app-center/events`, with reconnect resync and on-demand remote machine subscriptions in the App Center.
- Folded per-Session live streaming (monotonic `<epoch>-<seq>` cursor, bounded 10k/8MB replay ring, and co-owned `StreamImages`) into `SessionManager` via internal `SessionStreams`, rewrote `packages/server/src/http/sse.ts` on top of `eventStream`, and renamed `ChannelEvent` to `SessionStreamEvent`.
- Replaced `Channels` / `HMR_CHANNELS_RESOURCE_ID` with a server-internal `HostEvents` / `HostNotifier` carrying only `web_updated` and `contributions_changed`, served `GET /api/events` directly over `liveEventStream` with `ProjectEvents.subscribeUser` and `HostNotifier`, and removed the empty `SessionsModule.userEvents` web slot.

## Compatibility

- External server plugins that `@Use()` `Channels` or call `userChannelKey` must migrate to either `ProjectEvents` (for project-scoped session list projections) or a plugin-owned `liveEventStream` route paired with `openEventStream` from `@prismshadow/penguin-web-plugin`.
- External web modules that contributed to `SessionsModule.userEvents` (`UserEventHandler`) must open their domain stream via `openEventStream` or subscribe to `/api/events` projections via `subscribeUserEvents`.
