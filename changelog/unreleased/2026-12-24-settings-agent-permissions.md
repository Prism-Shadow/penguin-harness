# Settings: a page for what an Agent may do

- **Date:** 2026-12-24
- **Type:** feature
- **Scope:** `library/setting`, `library/sandbox`, `library/session`, `plugins/browser-automation`, `web`

[中文版](2026-12-24-settings-agent-permissions.zh.md)

- Added the page Agent permissions to the next Settings (still behind `VITE_NEW_SETTINGS`). One list says what an Agent may do in a new conversation: read and change files in the workspace and elsewhere, go online, run commands. Each default permission is a column with a check, a cross, or "Asks".
- An administrator chooses the default by its column. A default that lets more through asks for a yes first and says what it adds. Switching the sandbox off asks in the same way.
- Everyone else reads the column that holds for them, with one sentence on who decides.
- When the default needs a sandbox and no backend works, a warning at the top of the page says that every command is refused, with a button to install a backend or check again.
- Joined the browser an Agent uses, whether you can click while it works, and your paired Chromes on the same page. The presets table, the temporary directory, masked paths and the backends are under Advanced.
- `GET /api/projects/:projectId/chat-defaults` now also reports `sandbox.refusesCommands` and `sandbox.closedTemp`.
- The Chinese texts of the sandbox now say 沙箱 everywhere instead of mixing in 沙盒.
