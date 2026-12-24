# 两个很小的包并入更大的包

- **Date:** 2026-12-22
- **Type:** refactor
- **Scope:** `library/agent`, `library/toolchain`, `library/http`, `plugins/computer-use`
- **PR:** [#2415](https://github.com/Prism-Shadow/penguin-harness/pull/2415)

[English](2026-12-22-fold-small-packages.md)

仓库里的库从 24 个变为 23 个，包从 16 个变为 15 个。使用 PenguinHarness 的人和插件作者都不受影响。

## 细节

- `library/agent-api` 并入 `library/agent`，入口为 `@prismshadow/penguin-library-agent/agent-api` 与 `…/agent-api-repo`。公开 Agent API 的路径前缀放在 `library/http`，登录检查从那里读取。
- 接口里指代模型的 `ModelRefDto` 放到 `library/http`，模型库不再因此依赖会话库。
- `packages/skills` 并入 `library/toolchain`，入口为 `@prismshadow/penguin-library-toolchain/skills`。本仓库的新插件用其中的 `validateSkillDir` 检查 Skill。
- `isomorphic-git` 只有 `library/workbench` 的测试在用，改为开发依赖。`packages/landing` 不再列出没有用到的 `remark-gfm`。
- Skill `penguin-plugin` 只提到仓库外的插件作者也能安装的检查方法。
- `@penguinharness/computer-use` 升到 0.1.7：包文件里换成了新的检查工具名，功能不变。
- 不论 pnpm 怎样链接各个库，`library/trace` 都能认出错误类的任一副本；读不到的历史因此总会给出正确的错误码。
