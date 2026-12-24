# Bubblewrap sandbox (Linux)

## When to use

Commands, hooks, local MCP servers and file tools of an Agent on Linux must stay inside its Workspace, and may be cut off from the network.

## How

There is no command. An administrator turns it on in **Settings › Plugins › Agent Sandbox**, and a conversation picks its level with the **Permissions** button. The card says what this machine enforces. The levels and what they cover are in [Settings](../../../guides/settings.md).

## Limits

- Linux only, and the kernel must allow unprivileged user namespaces. Ubuntu 23.10 and later refuse them unless a profile is installed; `sandbox-dsh` then confines file writes instead. The one-time step for Ubuntu is in [the CLI quickstart](../../../guides/quickstart-cli.md).
- The network is either open or closed: "localhost only" is not supported.
- A confined command cannot write the Agent's own state (instructions, Skills, memory, schedules). If the task needs that, ask the user to give the conversation full access.
- When a command fails with a permission or network error, check the level before you look for another cause. Never try to get around it.

## Extend

Another backend is a server module that contributes to `SandboxModule.providers` (see [Contribution Slots](../../contributions.md)) and declares only the dimensions it can enforce: the server refuses a policy no backend covers, instead of enforcing part of it.
