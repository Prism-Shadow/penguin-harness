# WSL sandbox (Windows)

## When to use

Commands and file tools of an Agent on Windows must stay inside its Workspace, and may be cut off from the network.

## How

There is no command. An administrator turns it on in **Settings › Plugins › Agent Sandbox**, and a conversation picks its level with the **Permissions** button. The card says what this machine enforces. The levels and what they cover are in [Settings](../../../guides/settings.md).

It has to be set up once on its card: install WSL (an administrator's step), then **Initialize sandbox distro**.

## Limits

- Commands run in Linux, not in Git Bash. The Workspace is at `/mnt/<drive>/…`; a Windows path means nothing there, and Windows programs do not start. Add Linux tools with the card's **Packages**.
- Hook scripts, Goal mode's included, do not run under it, and a Workspace on a network share cannot be confined.
- A confined command cannot write the Agent's own state (instructions, Skills, memory, schedules). If the task needs that, ask the user to give the conversation full access.
- When a command fails with a permission or network error, check the level before you look for another cause. Never try to get around it.

## Extend

Another backend is a server module that contributes to `SandboxModule.providers` (see [Contribution Slots](../../contributions.md)) and declares only the dimensions it can enforce: the server refuses a policy no backend covers, instead of enforcing part of it.
