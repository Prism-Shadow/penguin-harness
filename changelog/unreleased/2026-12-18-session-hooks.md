# Opt-in Codex-shaped session hooks

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `amsp`, `core`, `server`, `cli`, `docs`
- **PR:** [#2303](https://github.com/Prism-Shadow/penguin-harness/pull/2303)

[中文版](2026-12-18-session-hooks.zh.md)

Added opt-in Codex-shaped session hooks (12 Codex events and 6 Penguin additions) sharing one configuration and SDK/host API, while keeping legacy hook packages such as Goal and Plan unchanged.

## Details

- Exposed session hook opt-in via `createAgent({ sessionEvents })` and the `AgentAssembly.sessionEvents` host callback, with `PermissionRequest` governing manual approval decisions and `PreToolUse` handling argument rewrites.
- Extended `PluginLibraryModule.hooks` so hook packages can contribute named session events in a nested `hooks` map whose commands run relative to the installed package directory, without installation implicitly granting execution.
- Kept new session hooks off by default behind scoped SHA-256 grants and a review mode (`PENGUIN_SESSION_HOOK_GRANTS=review`) that logs matched grant IDs on event match without running hooks.
- Recorded model-visible `ToolResultTransform` output projections (`hook_projection`) beside immutable raw Trace outputs so replays reuse them without re-running historical hooks.
