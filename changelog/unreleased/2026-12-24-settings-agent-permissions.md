# Settings: a page for what an Agent may do

- **Date:** 2026-12-24
- **Type:** feature
- **Scope:** `library/setting`, `library/sandbox`, `library/session`, `plugins/browser-automation`, `web`

[中文版](2026-12-24-settings-agent-permissions.zh.md)

- Added the page Agent access to the next Settings (still behind `VITE_NEW_SETTINGS`). One list says what an Agent may do in a new conversation: read and change files in the workspace and elsewhere, go online, run commands. Each default permission is a column with a check, a cross, or "Asks".
- An administrator chooses the default by its column. Every change on the page that holds an Agent less asks for a yes first and says what it lets through: a wider default, the sandbox switched off, a looser presets table, a masked path taken off the list, the temporary folder opened again. It compares with what the server holds at that moment, also when another window changed it.
- Everyone else reads the column that holds for them, with one sentence on who decides.
- When the default needs a sandbox and no backend works, a warning at the top of the page says that every command is refused, with a button to install a backend or check again.
- Joined the browser an Agent uses, whether you can click while it works, and your paired Chromes on the same page. The presets table, the temporary folder, masked paths and the backends are under Advanced.
- Choosing your own Chrome for your Agents, and switching Chrome extension connections on for everyone, now ask first, in today's Settings too.
- `GET /api/projects/:projectId/chat-defaults` now also reports `sandbox.refusesCommands`, `sandbox.closedTemp` and `sandbox.closedTempSupported`.
- Fixed a link or a search result to a setting inside a closed fold: it now ends at the setting. Before, the page could stay at its top.
- The app's Chinese texts about the sandbox now say 沙箱 and 临时文件夹 throughout, instead of mixing in 沙盒 and 临时目录.
