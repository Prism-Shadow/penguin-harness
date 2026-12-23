# Install a release without losing the Home selection

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `bootstrap`, `installer`, `server`, `machine`, `plugin`
- **PR:** [#2325](https://github.com/Prism-Shadow/penguin-harness/pull/2325)

[Chinese version](2026-12-18-activate-home-release.zh.md)

An ordinary launch seeds an empty Home. Starting another build does not switch an existing Home to that build. If files are missing, the same shipped image can put them back without rewriting the selection or its installation receipt.

If the selected release cannot start, the server warns and uses the packaged application and Web UI for this run. The next launch retries the selection. You can also sign in and apply an HMR update. Unsafe storage paths are still rejected.

To switch a stopped Home, use the target-specific `install.sh --manifest <path|url> --registry <url>`. It uses the verified runtime's Node and needs no system Node. The installer checks the staged files before committing `hmr/harness.json`. After an interruption, it rolls back only if the switch did not commit. If the outcome is unknown, it keeps the backup and journal.

The installer reads library packages directly from `npm pack`. The host lists each required library once, without embedding its files. An ordinary plugin install still checks the whole package.
