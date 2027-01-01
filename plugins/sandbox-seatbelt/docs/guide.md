# Seatbelt sandbox (macOS)

## When to use

Commands, hooks, local MCP servers and file tools of an Agent on macOS must stay inside its Workspace, and may be cut off from the network.

## How

There is no command. An administrator turns it on in **Settings › Plugins › Agent Sandbox**, and a conversation picks its level with the **Permissions** button. The card says what this machine enforces. The levels and what they cover are in [Settings](../../../guides/settings.md).

## Limits

- macOS only. It uses `/usr/bin/sandbox-exec`, which every macOS has.
- It enforces every level: file writes, no network or localhost only, hidden paths, a closed temporary directory.
- A confined command cannot write the Agent's own state (instructions, Skills, memory, schedules). If the task needs that, ask the user to give the conversation full access.
- When a command fails with a permission or network error, check the level before you look for another cause. Never try to get around it.

## Extend

Another backend is a server module that contributes to `SandboxModule.providers` (see [Contribution Slots](../../contributions.md)) and declares only the dimensions it can enforce: the server refuses a policy no backend covers, instead of enforcing part of it.
