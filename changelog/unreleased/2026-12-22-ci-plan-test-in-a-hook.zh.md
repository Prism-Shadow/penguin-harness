# CI 规划器的测试不再改动调用者的仓库

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `scripts`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2335](https://github.com/Prism-Shadow/penguin-harness/pull/2335)

[English](2026-12-22-ci-plan-test-in-a-hook.md)

`scripts/test/ci-plan.test.mjs` 会创建一个 Git 仓库作为测试数据。从 Git 钩子中运行时，它改动的却是钩子所属仓库的配置和分支。现在它会先清除 Git 的仓库变量。
