# Backward compatibility

- **Date:** 2026-12-15
- **Type:** feature
- **Scope:** `web`, `cli`, `server`, `library/plugin`
- **PR:** [#2257](https://github.com/Prism-Shadow/penguin-harness/pull/2257)

[中文版](2026-12-15-backward-compatibility.zh.md)

## Cancelling an install on a server older than cancelling

[Installs can be cancelled midway](2026-12-15-plugin-install-cancel.md). A server that predates this never sends the stream's `run` event, and it ignores the `run` id in the request. While such a server's part of an install runs, the Web App therefore offers no **Cancel**: the install dialog shows only **Continue in background**, the update dialog's Cancel stays disabled, and a running row in the batch dock has no cancel icon. Steps the page runs itself, such as adding the plugin to Agents or preparing its apps, can still be cancelled and undone. In the CLI, Ctrl-C asks the server to cancel. When the server cannot, the CLI says so and exits; the install goes on there.

An older Web App talking to a new server sends no `run` id and skips the `run` event, so it behaves as before: its installs cannot be cancelled.

Nothing is stored on disk in a new shape, and no data is migrated. Rollback journals live under `<plugins prefix>/.install/` only while an install runs.

### What you need to do

Nothing. Updating the server makes Cancel available.

### Lifetime

Until 1.0. Whoever prepares 1.0 removes the branches that treat a missing `run` event as "cannot cancel": `cancelView`'s `hidden` case for the server part in `library/plugin/src/web/use-install-run.ts`, the `cancellable === null` case in `plugin-package-update.tsx` and `plugin-batch-install.tsx`, and the `install_not_found` retry and `cannotCancel` message in `packages/cli/src/commands/plugin-install-cancel.ts`.
