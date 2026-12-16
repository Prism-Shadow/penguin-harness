# Backward compatibility

- **Date:** 2026-12-15
- **Type:** feature, fix
- **Scope:** `web`, `cli`, `server`, `core`, `library/plugin`, `library/agent`
- **PR:** [#2257](https://github.com/Prism-Shadow/penguin-harness/pull/2257), [#2144](https://github.com/Prism-Shadow/penguin-harness/pull/2144)

[中文版](2026-12-15-backward-compatibility.zh.md)

## Cancelling an install on a server older than cancelling

[Installs can be cancelled midway](2026-12-15-plugin-install-cancel.md). A server that predates this never sends the stream's `run` event, and it ignores the `run` id in the request. While such a server's part of an install runs, the Web App therefore offers no **Cancel**: the install dialog shows only **Continue in background**, the update dialog's Cancel stays disabled, and a running row in the batch dock has no cancel icon. Steps the page runs itself, such as adding the plugin to Agents or preparing its apps, can still be cancelled and undone. In the CLI, Ctrl-C asks the server to cancel. When the server cannot, the CLI says so and exits; the install goes on there.

An older Web App talking to a new server sends no `run` id and skips the `run` event, so it behaves as before: its installs cannot be cancelled.

Nothing is stored on disk in a new shape, and no data is migrated. Rollback journals live under `<plugins prefix>/.install/` only while an install runs.

### What you need to do

Nothing. Updating the server makes Cancel available.

### Lifetime

Until 1.0. Whoever prepares 1.0 removes the branches that treat a missing `run` event as "cannot cancel": `cancelView`'s `hidden` case for the server part in `library/plugin/src/web/use-install-run.ts`, the `cancellable === null` case in `plugin-package-update.tsx` and `plugin-batch-install.tsx`, and the `install_not_found` retry and `cannotCancel` message in `packages/cli/src/commands/plugin-install-cancel.ts`.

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
