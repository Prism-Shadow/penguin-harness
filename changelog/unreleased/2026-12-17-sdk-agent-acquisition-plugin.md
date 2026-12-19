# Inject SDK Agent acquisition into session creation and resume

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `core`, `library/session`, `library/platform`, `server`
- **PR:** [#2242](https://github.com/Prism-Shadow/penguin-harness/pull/2242)

[Chinese](2026-12-17-sdk-agent-acquisition-plugin.zh.md)

Routed existing-Agent acquisition for new sessions and cold restores through an injected directory-based `SdkAgentAcquisition` capability from `@prismshadow/penguin-library-session`'s `./plugin` entry.

## Details

- Exported `./plugin` from `@prismshadow/penguin-library-session` with narrow structural Session contracts (`SessionCreator`, `SessionResumer`, `OpenedSdkAgent`) returned by `SdkAgentAcquisition.openExisting(agentDir, options)`.
- Bound directory-opened `Agent` instances authoritatively to their resolved directory across context re-reads, compaction, vault/skills/hooks/memory/schedules, traces, scratchpad, and temporary workspaces, while keeping host identity distinct from location and sharing the resolved directory with host-side Trace lookup.
- Switched host Project config delivery to a per-operation reader (`projectConfig: () => loadConfig(projectId)`) so each `SessionService.createSession` and no-Trace `switchTo` decides against one `ProjectConfig` snapshot without cross-session overwrites on concurrent calls, preserving config read errors.
- Stopped initializing missing Agents when opening existing state: a missing Agent directory or `system_config.yaml` returns HTTP `404` (`agent_not_found`) without workspace-switch retry, while invalid config or filesystem errors still propagate.
