# CI 在类型检查基于服务端源码编译的插件前先构建服务端

- **Date:** 2026-12-03
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2042](https://github.com/Prism-Shadow/penguin-harness/pull/2042)

[English](2026-12-03-ci-plan-server-source-readers.md)

有些插件基于服务端源码编译：其 tsconfig 继承服务端的 tsconfig，browser-automation 即是如此。PR 的类型检查包含这类插件时，CI 规划现在会一并构建服务端（`typecheck_build` 中加入 `@prismshadow/penguin-server...`）。这些插件的程序要读取服务端构建生成的 `src/ifaces.json`，而没有任何 `package.json` 依赖会把服务端带进构建。此前，若一次改动只类型检查服务端与这类插件，服务端本身及依赖它的包都不会被构建，插件的 `tsc` 因找不到 `ifaces.json` 报 TS2307。
