# The CI planner's test leaves the caller's repository alone

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `scripts`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2335](https://github.com/Prism-Shadow/penguin-harness/pull/2335)

[中文版](2026-12-22-ci-plan-test-in-a-hook.zh.md)

`scripts/test/ci-plan.test.mjs` makes a Git repository as its fixture. Run from a Git hook, it changed the configuration and the branch of the repository the hook ran for instead. It now drops Git's repository variables first.
