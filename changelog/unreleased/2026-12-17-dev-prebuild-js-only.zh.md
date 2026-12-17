# 在仅 JS 构建中跳过领域库类型声明并加固并发开发预构建

- **Date:** 2026-12-17
- **Type:** fix
- **Scope:** `tooling`, `server`, `cli`
- **PR:** [#2295](https://github.com/Prism-Shadow/penguin-harness/pull/2295)
- **Issue:** [#2294](https://github.com/Prism-Shadow/penguin-harness/issues/2294)

[English](2026-12-17-dev-prebuild-js-only.md)

`PENGUIN_BUILD_JS_ONLY=1` 在 `library/*` 下的 21 个领域库、`packages/hmr` 与 `packages/skills` 中跳过了 TypeScript 声明生成，`scripts/dev-prebuild.mjs` 改为记录安装后的锁文件哈希、在前序步骤失败时中止等待中的并发调用，并在构建前校验 `@prismshadow/penguin-ui` 的工作区符号链接。

## 细节

- 更新了 `library/{agent,agent-api,auth,cli,db,docs,http,machine,messaging,model,observability,organization,platform,plugin,project,sandbox,session,setting,terminal,trace,workbench,workspace}`、`packages/hmr` 与 `packages/skills` 的 `tsup.config.ts`，在 `PENGUIN_BUILD_JS_ONLY=1` 时设置 `dts: !jsOnly` 与 `clean: jsOnly ? ["!**/*.d.ts"] : true`，与 `packages/server/tsup.config.ts` 保持一致。
- 更新了 `scripts/dev-prebuild.mjs` 中的 `ensureInstalled()`，在 `pnpm install` 完成后重新计算 `lockfileHash()`，并调用 `verifyUiWorkspaceLink()`，使 `@prismshadow/penguin-ui` 退化为注入副本时立即失败并输出 peer 依赖对齐诊断。
- 在 `scripts/dev-prebuild.mjs` 的 `BUILD_STAMP` 中记录 `"ok"` 与 `"fail"` 状态，使等待锁的并发调用在首个预构建失败后立即退出，不再重复发起第二轮完整构建。
- 在 Windows 下以 `shell: true` 启动 `pnpm` 时，于 `scripts/dev-prebuild.mjs` 与 `scripts/ci-build.mjs` 中传入单条命令字符串，消除 Node 24 的 `DEP0190` 警告。
