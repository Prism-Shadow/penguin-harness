# Model thinking capabilities and single-pass effort clamping

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `model-catalog`, `server`, `cli`, `web`
- **PR:** [#2035](https://github.com/Prism-Shadow/penguin-harness/pull/2035)
- **Issue:** [#1959](https://github.com/Prism-Shadow/penguin-harness/issues/1959)

[中文版](2026-12-02-model-thinking-capabilities.zh.md)

Implemented per-model thinking capability declarations, single-pass preference resolution across session, agent, and project defaults, and capability-aware effort pickers across the Web App, Workbench SDK, and CLI ([PRFC-0040](https://github.com/Prism-Shadow/penguin-harness/pull/1980)).

## Catalog and configuration

- Added `thinking_levels` (`"none"`, `"minimal"`, `"low"`, `"medium"`, `"high"`, `"xhigh"`, `"max"`) to `.project_config.toml` `[[models]]` entries, `GET` / `PUT /models`, and machine model synchronization.
- Populated `thinkingLevels` across built-in catalog presets to distinguish non-thinking (`[]`), mandatory-thinking, and toggleable-thinking models, falling back to `protocolThinkingLevels` when custom models omit `thinking_levels` or use a non-catalog `clientType`.

## Runtime resolution and session persistence

- Resolved the first configured thinking preference across `Session -> Agent -> Project` and clamped it once against the active model's supported set (`clampThinkingLevel`), without falling back to lower tiers when `"none"` clamps to the lowest mandatory level or when positive levels clamp to `undefined` on non-thinking models.
- Persisted distinct session pin states in SQLite, kernel trace records, and HTTP/AMSP payloads for unpinned (`undefined`), explicit thinking suppression (`"none"` / `thinkingSuppressed`), and subagent parent-inheritance overrides (`"inherit"` / `thinkingInherited`).
- Deferred session pin clamping across compacting model switches until outgoing-model summarization committed, kept the `run_subagent` tool schema static, and omitted wire `thinkingLevel` when a live pin cleared a construction default.

## Web, workbench, CLI, and documentation

- Bound the chat composer, subagent dock, agent settings, project chat defaults, model capability editor, workbench picker (`getChatThinkingOptions`), and CLI `/thinking` and `--thinking` controls to the active model's supported thinking levels.
- Updated English and Chinese documentation under `packages/docs/content/` to cover `thinking_levels`, `"none"`, and single-pass clamping.
