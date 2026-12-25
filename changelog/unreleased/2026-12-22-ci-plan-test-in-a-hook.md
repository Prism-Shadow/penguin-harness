# The CI planner's test leaves the caller's repository alone

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `scripts`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2335](https://github.com/Prism-Shadow/penguin-harness/pull/2335)

[中文版](2026-12-22-ci-plan-test-in-a-hook.zh.md)

`scripts/test/ci-plan.test.mjs` makes a Git repository as its fixture. Run where Git names a repository in the environment, as in a hook, it wrote to that one instead: a "CI test" identity and another work tree in its configuration, and commits named "fixture" on its branch. The suite now drops Git's repository variables before it starts, and a scenario runs it as a hook would.
