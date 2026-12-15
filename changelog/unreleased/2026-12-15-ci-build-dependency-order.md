# CI builds a dependency cycle only after the cycle it imports

- **Date:** 2026-12-15
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2249](https://github.com/Prism-Shadow/penguin-harness/pull/2249)

[中文版](2026-12-15-ci-build-dependency-order.zh.md)

Every CI build now runs through `scripts/ci-build.mjs`: the setup action's `build` input, npm packaging's build, and the browser smoke and nightly e2e builds. The script resolves the selection with pnpm as before and turns it into build jobs: each dependency cycle of the workspace graph is one job, and so is every other package. A job is one pnpm run, and it starts once every job it depends on has finished, also through packages the selection leaves out. No more packages build at once than pnpm's own default allows (four on the Linux runners).

pnpm's own order put every cycle it found into one chunk once no package of the selection was free, including a cycle that depends on another. The narrow selection of a change confined to a library's web half (`@prismshadow/penguin-web^...`) therefore started `library/organization` beside `library/http`, before `library/http` had built, and `test (web-1)` / `test (web-2)` failed in the build step with `Cannot find module '@prismshadow/penguin-library-http/contained-file'`. The selections themselves are unchanged.

The Nightly workflow now also requires `scripts/ci-build.mjs` in the commit it validates.
