# An Agent's page is about the Agent, and its parts are rows

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `web`

[中文版](2026-12-25-agent-page.zh.md)

The strip of nine tabs is gone. An Agent's page opens with its picture, name and description, a button for a new conversation and one to edit the profile. Under them is one row for each part, with its count: instructions, tools, plugins, runtime, memory, keys, schedules and API. The last three conversations and the cost of the last 30 days follow. The id, the folder, the author, export, replace and restore are under Advanced. Links to the old tabs still open their part.

- **Tools:** each tool is a row, named by what it does. Its permission is saved as you choose it. Its limits are in the row's menu, and so is Edit for an MCP server. A server you add, or one a plugin brings, stays in the list when you add another.
- **Runtime:** the limits of a task and the compaction settings are two cards, and each saves on its own.
- **Instructions:** `AGENTS.md` comes first. The system prompt template and its placeholders are folded under it.
- **Conversations:** all conversations with the Agent have a list of their own.

What was called the kernel is now the default configuration.
