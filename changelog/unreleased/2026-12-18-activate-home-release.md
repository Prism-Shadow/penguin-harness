# Unified Active Release Selection per Home and Manifest Activation

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `installer`, `server`, `machine`

[Chinese version](2026-12-18-activate-home-release.zh.md)

Enforces one authoritative active release selection per Home (`<root>/hmr/harness.json`) across ordinary server startup and opt-in pinned-manifest installs, sharing one carried-store validation and atomic commit pipeline.

## Details

- Ordinary launch (`syncCarriedImage` in `packages/server/src/boot.ts` and `packages/server/src/carried-image.ts`) seeds an empty Home once, keeps any valid existing selection regardless of carrier version, and fails closed on broken or symlinked Home storage without falling back to the packaged build.
- Opt-in `install.sh --manifest <path|url> --registry <url>` stages pinned Linux x64 releases through the bundled runtime `bootstrap.mjs` without system Node, then explicitly activates the carried image in a stopped `PENGUIN_HOME` (default `~/.penguin/data`) via `dist/carried-image.js` while leaving ordinary non-manifest installer behavior unchanged.
- Explicit activation serializes on `<root>/server.owner` (`acquireRootOwner`) so a running Home is never overwritten, validates staged contents and existing carried namespaces before the single atomic `harness.json` rename, and fails closed on symlinks.
- `install.sh` records Home activation in `.swap-journal` and verifies commit status via `verify-committed` on interruption or restart, rolling back definite pre-commit failures, preserving committed switches without reporting false failure, and keeping backup and journal intact if commit state is indeterminate.
