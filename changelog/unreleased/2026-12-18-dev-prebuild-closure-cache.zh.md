# 跳过源码直读包的预构建并按输入哈希缓存开发预构建产物

- **Date:** 2026-12-18
- **Type:** fix
- **Scope:** `tooling`, `server`, `cli`
- **PR:** [#2295](https://github.com/Prism-Shadow/penguin-harness/pull/2295)
- **Issue:** [#2294](https://github.com/Prism-Shadow/penguin-harness/issues/2294)

[English](2026-12-18-dev-prebuild-closure-cache.md)

`scripts/dev-prebuild.mjs` 从预构建集合中剔除了直接消费 TypeScript 源码的工作区包与测试套件，用输入内容哈希与产物完整性校验替代了 5 秒跳过窗口，改为在安装完成后计算锁文件哈希、在前序预构建失败时中止等待中的并发调用，并在构建前校验 `@prismshadow/penguin-ui` 的工作区符号链接。

## 细节

- 更新了 `scripts/dev-prebuild.mjs` 中的 `DEV_PREBUILD_FILTERS`，排除开发期直接从源码读取的包（`@prismshadow/penguin-web-plugin`、`@prismshadow/penguin-hmr`、`@prismshadow/skills` 以及非 CLI 的 `library/*` 包）和 `@penguinharness/penguin-testing-electron`，同时保留 `@prismshadow/penguin-library-cli` 与各内容/代码插件。
- 以记录在 `BUILD_STAMP` 中的 `buildInputHash()` 与 `outputsReady()` 替代 5 秒的 `SKIP_WINDOW_MS` 重建窗口，使无改动重启及纯前端改动可直接跳过构建，而重新安装或产物缺失时会自动失效重建。
- 更新了 `scripts/dev-prebuild.mjs` 中的 `ensureInstalled()`，在 `pnpm install` 完成后重新计算 `lockfileHash()`，并在 `@prismshadow/penguin-ui` 的各工作区消费方上调用 `verifyUiWorkspaceLink()`，使退化为注入副本时立即失败并输出 peer 依赖对齐诊断。
- 在 `scripts/dev-prebuild.mjs` 的 `BUILD_STAMP` 中记录 `"ok"` 与 `"fail"` 状态，使等待锁的并发调用在首个预构建失败后立即退出，不再重复发起第二轮构建。
- 在 Windows 下以 `shell: true` 启动 `pnpm` 时，于 `scripts/dev-prebuild.mjs` 与 `scripts/ci-build.mjs` 中传入单条命令字符串，消除 Node 24 的 `DEP0190` 警告。
