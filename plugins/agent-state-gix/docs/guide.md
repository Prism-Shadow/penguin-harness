# gitoxide for Agent State

## When to use

It is always at work: each time a workbench's source changes, the server records a version with this engine. Use it knowingly only to explain where those versions are, or why a machine without Git still has them.

## How

There is no command and no Skill. The versions are commits in `agent_state.git/`, beside the Agent's `agent_state/`; list and restore them from the workbench's version history. The rules are in [Skills & Plugins](../../../guides/skills.md).

## Limits

- Only a workbench's source is recorded. Its data, its state file and the rest of the Agent State are not.
- The native half exists for eight systems and processors (Linux with glibc or musl, macOS, Windows; x64 and arm64).

## Extend

Another engine is a server module that contributes to `AgentStateHistoryModule.engines` (see [Contribution Slots](../../contributions.md)). `@penguinharness/agent-state-gitcl` is a second one, on the Git command line.
