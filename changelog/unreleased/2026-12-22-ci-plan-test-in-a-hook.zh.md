# CI 规划器的测试不再改动调用者的仓库

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `scripts`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2335](https://github.com/Prism-Shadow/penguin-harness/pull/2335)

[English](2026-12-22-ci-plan-test-in-a-hook.md)

`scripts/test/ci-plan.test.mjs` 会创建一个 Git 仓库作为测试数据。如果运行环境里已经由 Git 指定了仓库（例如在钩子中），它写入的就是那个仓库：配置里多出 "CI test" 身份和另一个工作区，分支上多出名为 "fixture" 的提交。现在，测试开始前会清除 Git 的仓库变量，并有一个场景按钩子的方式运行它。
