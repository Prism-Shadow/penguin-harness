# Git CLI for Agent State

## When to use

To record workbench versions with the `git` program of the machine instead of the built-in engine, for example to compare the two. Nothing needs it by default.

## How

It adds an engine to the server; there is no command and no Skill. An administrator enables the plugin, then picks the engine in **Settings › General › Agent State Engine**. A workbench's versions are listed and restored the same way under every engine.

## Limits

- It needs `git` on the server's PATH and looks for it once per process.
- Only an administrator can change the engine, for the whole server.

## Extend

Another engine is a server module that contributes to `AgentStateHistoryModule.engines` (see [Contribution Slots](../../contributions.md)). Its commits must be byte for byte those of the other engines, so that a history written by one is read by all.
