# Backward compatibility

- **Date:** 2026-12-15
- **Type:** fix
- **Scope:** `core`, `server`, `library/agent`
- **PR:** [#2144](https://github.com/Prism-Shadow/penguin-harness/pull/2144)

[中文版](2026-12-15-backward-compatibility.zh.md)

The product owner chose the section below on 2026-12-15.

## Memory a linked Git worktree kept on its own

A directory in a linked Git worktree now shares memory with the same directory in the main checkout ([chat lists only the memories relevant to the Session](2026-12-12-session-memory.md)). Earlier builds gave each linked worktree its own Workspace memory, so the old shape still supported is a Workspace scope whose `.workspace` marker names a directory inside a linked worktree.

When a data root is opened, each such scope is merged into the main checkout's scope once. Every memory is copied: a topic with its folder, a folder on its own, and any other file. A memory the main checkout already holds exactly is not copied again. A memory whose name is already taken there is copied as `<name>-worktree`, and the topic's links into its folder are renamed with it. Nothing in the main checkout's scope is overwritten. The main checkout's `MEMORY.md` gains a line for each copied topic: the worktree's own line where it had one, otherwise a line made from the topic's name and description. The old scope keeps all of its files and is marked as merged. Agent settings no longer list it, and the Agent's memory count leaves it out.

### Scope

Every Agent in every Project of a data root opened by the server or the SDK of this build, once per start. A scope that is already marked is skipped, so the merge never runs twice. A worktree that no longer exists, or whose main checkout is gone, keeps its memory where it is.

### What you need to do

Nothing. The worktree's memories now appear under the main checkout's Workspace in Agent settings. Where one was renamed, compare the two copies and keep the one you want.

### Lifetime

Until 1.0. Whoever prepares 1.0 removes `packages/core/src/state/worktree-memory-merge.ts` and its test, its calls in `createAgent` (`packages/core/src/agent.ts`) and in the server's `migrateDataRoot` (`packages/server/src/layout/migrate-data-root.ts`), and the merged-scope filters in `library/agent` (`MemoryService.listScopes`, `AgentService.memoryCount`) and their test. The old scopes stay on disk as user data.
