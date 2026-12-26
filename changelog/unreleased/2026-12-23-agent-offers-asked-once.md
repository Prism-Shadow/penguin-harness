# Conversations of one Agent ask once for its Skills and modes

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `server`

[中文版](2026-12-23-agent-offers-asked-once.zh.md)

Every conversation that opened asked the server again for its Agent's Skills, for its plugins and for the whole plugin library: nine quick clicks asked 27 questions. Conversations of one Agent now share one answer, and it is asked for after the messages.

## Details

- The Skills and modes already known are there as soon as the message box is.
- A plugin, Skill, hook package or MCP server installed, updated or removed shows in every open window at once, for an Agent on another machine too. Before, an open conversation kept its old list.
- A file edited by hand shows in the next conversation opened. If the last answer is less than two seconds old, it shows in the one opened after that.
