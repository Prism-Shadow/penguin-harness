# Two very small packages become part of larger ones

- **Date:** 2026-12-22
- **Type:** refactor
- **Scope:** `library/agent`, `library/toolchain`, `library/http`, `plugins/computer-use`
- **PR:** [#2415](https://github.com/Prism-Shadow/penguin-harness/pull/2415)

[中文](2026-12-22-fold-small-packages.zh.md)

The repository has 23 libraries instead of 24, and 15 packages instead of 16. Nothing changes for people who use PenguinHarness or write plugins for it.

## Details

- `library/agent-api` is part of `library/agent`, as `@prismshadow/penguin-library-agent/agent-api` and `…/agent-api-repo`. The path prefix of the public Agent API is in `library/http`, where the sign-in check reads it.
- `ModelRefDto`, the name of a model in the API, is in `library/http`, so the model library no longer depends on sessions through it.
- `packages/skills` is part of `library/toolchain`, as `@prismshadow/penguin-library-toolchain/skills`. A new plugin in this repository checks its Skills with `validateSkillDir` from there.
- `isomorphic-git` is a development dependency of `library/workbench`, whose tests are its only user. `packages/landing` no longer lists `remark-gfm`, which it did not use.
- The `penguin-plugin` Skill names only checks that a plugin author outside this repository can install.
- `@penguinharness/computer-use` is 0.1.7: its package file names the moved checker. What it does is the same.
- `library/trace` recognises a refusal from any copy of the error class, so that a history it may not read answers with the right code however pnpm links the libraries.
