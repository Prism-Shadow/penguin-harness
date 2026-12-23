# The result of background work arrives after you save settings

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `platform`, `session`
- **PR:** [#2423](https://github.com/Prism-Shadow/penguin-harness/pull/2423)

[中文版](2026-12-23-background-reports-after-save.zh.md)

- When background work ends after you saved settings, the main agent is now told so once, like at any other time: a subagent that completed, failed or was stopped, and a finished background command. Before this, the notice was lost if the Session had run or been opened on the new settings in between, and the agent could wait for it without end. This was so for saved model or provider settings, an edit of the Project's configuration file, a refreshed provider key, the hook switch, a reset of the agent's settings, and a plugin, hook or MCP server installed or removed.
- When the main agent is idle, the Task that such a notice starts now runs with the settings saved since, for example a new API key.
- `penguin run`, `session input` and an Agent API caller that waits for the final answer now also wait for background work that was started before such a save.
