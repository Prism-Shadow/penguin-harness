# Release, desktop and dev builds build dependency cycles in order too

- **Date:** 2026-12-15
- **Type:** process
- **Scope:** `ci`, `tooling`
- **PR:** [#2258](https://github.com/Prism-Shadow/penguin-harness/pull/2258)

[中文版](2026-12-15-ci-build-everywhere.zh.md)

The builds that still used pnpm's own order now run through `scripts/ci-build.mjs` as well, which builds each dependency cycle only after the cycles it imports ([2026-12-15-ci-build-dependency-order.md](2026-12-15-ci-build-dependency-order.md)):

- the root `build` script, which the release workflow's `Build (tsup + vite)` step runs, selects the whole workspace (`*`, the packages `pnpm -r build` builds), then links the CLI and stages the dev plugins as before;
- the release workflow's npm `Build and test` step and the desktop build workflow's build step build the whole workspace the same way; a tag or ref from before the script still runs `pnpm -r build`;
- `scripts/dev-prebuild.mjs` (the prestep of `pnpm dev`, `pnpm dev:server` and `pnpm dev:web`) builds its unchanged selection, the server and CLI closures plus the content plugins, through the script.

The packages each build selects, and what they write, are unchanged.
