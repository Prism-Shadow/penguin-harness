# Preview plugin updates by Agent

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `web`, `library/plugin`, `library/agent`
- **PR:** [#2286](https://github.com/Prism-Shadow/penguin-harness/pull/2286)

[中文版](2026-12-16-agent-plugin-update-preview.zh.md)

Added the plugin name and a backup reminder above the list of Agent copies an update will overwrite in the plugin market and Agent settings. Shortened the update button in the market to show the number of affected Agents.

## Details

- Grouped changes by Agent and labeled Skills and workbenches separately. Listed installed and target versions for Skills, workbenches and hooks and marked MCP servers for replacement.
- Allowed long names and versions to wrap in the preview.
- Kept the confirmation open during an update even if the user presses Esc or clicks outside it.
