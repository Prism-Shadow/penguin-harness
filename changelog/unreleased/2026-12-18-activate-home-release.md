# Unified Active Release Selection per Home and Manifest Activation

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `installer`, `server`, `machine`

[Chinese version](2026-12-18-activate-home-release.zh.md)

Enforces one authoritative active release selection per Home (`<root>/hmr/harness.json`) across ordinary server startup and opt-in pinned-manifest installs, sharing one carried-store validation and atomic commit pipeline.

## Details

- Ordinary launch (`syncCarriedImage` in `packages/server/src/boot.ts` and `packages/server/src/carried-image.ts`) seeds an empty Home once, keeps any valid existing selection regardless of carrier version, and fails closed on broken or symlinked Home storage without falling back to the packaged build.
- With the packed `install.sh --manifest <path|url> --registry <url>` for your target, the script runs `installer.mjs` with Node from the verified runtime. No system Node is required. `library/bootstrap` stages the pinned files. The installer can switch releases only while the target Home is stopped.
- Explicit activation serializes on `<root>/server.owner` (`acquireRootOwner`) so a running Home is never overwritten, validates staged contents and existing carried namespaces before the single atomic `harness.json` rename, and fails closed on symlinks.
- `install.sh` records Home activation in `.swap-journal` and verifies commit status via `verify-committed` on interruption or restart, rolling back definite pre-commit failures, preserving committed switches without reporting false failure, and keeping backup and journal intact if commit state is indeterminate.
