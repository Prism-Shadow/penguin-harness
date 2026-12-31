# CI 先构建被依赖的依赖环，再构建依赖它的环

- **Date:** 2026-12-15
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2249](https://github.com/Prism-Shadow/penguin-harness/pull/2249)

[English](2026-12-15-ci-build-dependency-order.md)

CI 的所有构建现在都经由 `scripts/ci-build.mjs`：setup action 的 `build` 输入、npm 打包的构建，以及浏览器冒烟与 Nightly e2e 的构建。脚本仍由 pnpm 解析所选的包，再把它们分成构建任务：工作区依赖图中的每个依赖环是一个任务，其余每个包各是一个任务。一个任务是一次 pnpm 运行，在它依赖的所有任务完成后才开始，经由所选范围之外的包间接依赖的也算在内。同时构建的包数不超过 pnpm 自己的默认上限（Linux 运行器上为四个）。

pnpm 自身的排序在所选包中已无可先构建的包时，会把找到的所有依赖环放进同一个 chunk，其中也包括依赖另一个环的环。因此，只改动某个 library 包 Web 部分的改动所得到的窄选择（`@prismshadow/penguin-web^...`）会与 `library/http` 同时、在其构建完成之前就开始构建 `library/organization`，`test (web-1)` / `test (web-2)` 在构建步骤中以 `Cannot find module '@prismshadow/penguin-library-http/contained-file'` 失败。所选的包本身不变。

Nightly 工作流现在也要求被验证的提交包含 `scripts/ci-build.mjs`。
