# Inject SDK Agent acquisition into session creation and resume

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `library/session`, `library/platform`, `server`
- **PR:** [#2242](https://github.com/Prism-Shadow/penguin-harness/pull/2242)

[Chinese](2026-12-17-sdk-agent-acquisition-plugin.zh.md)

Routed existing-Agent acquisition for new sessions and cold restores through an injected `SdkAgentAcquisition` capability from `@prismshadow/penguin-library-session`'s `./plugin` entry.

## Details

- Exported `./plugin` from `@prismshadow/penguin-library-session` so the server discovers it alongside Setting and shares one host-bound opener across session creation and cold restore.
- Stopped initializing missing Agents when opening existing state: a missing Agent directory or `system_config.yaml` returns HTTP `404` (`agent_not_found`) without workspace-switch retry, while invalid config or filesystem errors still propagate.
