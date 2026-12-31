# DSH sandbox (all systems)

## When to use

File writes must be confined on a machine where the stronger backend of its system cannot run. It works on Linux, macOS and Windows.

## How

There is no command. An administrator turns it on in **Settings › Plugins › Agent Sandbox**, and a conversation picks its level with the **Permissions** button. The card says what this machine enforces. The levels and what they cover are in [Settings](../../../guides/settings.md).

## Limits

- It confines file writes only: no network limit and no hidden paths. The temporary directory stays writable, and the Session's scratchpad is not writable.
- On Windows it cannot start bash. The server's environment needs `PENGUIN_SHELL=pwsh` or `PENGUIN_SHELL=powershell`, and a restart.
- A confined command cannot write the Agent's own state (instructions, Skills, memory, schedules). If the task needs that, ask the user to give the conversation full access.
- When a command fails with a permission or network error, check the level before you look for another cause. Never try to get around it.

## Extend

Another backend is a server module that contributes to `SandboxModule.providers` (see [Contribution Slots](../../contributions.md)) and declares only the dimensions it can enforce: the server refuses a policy no backend covers, instead of enforcing part of it.
