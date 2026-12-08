# CI 在类型检查基于服务端源码编译的插件前先构建服务端

- **Date:** 2026-12-03
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2042](https://github.com/Prism-Shadow/penguin-harness/pull/2042)

[English](2026-12-03-ci-plan-server-source-readers.md)

有些插件基于服务端源码编译：其 tsconfig 继承服务端的 tsconfig，browser-automation 即是如此。PR 的类型检查包含这类插件时，CI 规划现在会一并构建服务端（`typecheck_build` 中加入 `@prismshadow/penguin-server...`）。这些插件的程序要读取服务端构建生成的 `src/ifaces.json`，而没有任何 `package.json` 依赖会把服务端带进构建。此前，若一次改动只类型检查服务端与这类插件，服务端本身及依赖它的包都不会被构建，插件的 `tsc` 因找不到 `ifaces.json` 报 TS2307。

Dock 状态的测试在 Windows 上不再超时。底部 Dock 的高度规则从悬浮球的状态模块取用一个常量，而该模块导入 Web App 的 internal 总入口，于是每次 `import()` Dock 状态都会载入整个应用；第一次发生在 `beforeAll` 钩子里，在 Windows 运行器上超过了 10 秒的钩子时限。悬浮球的固定尺寸现在放在不导入任何模块的 `library/session/src/web/dock/launcher-geometry.ts`，由悬浮球的状态模块转出。

服务端 plugin-registry 测试中读取内置目录的 `beforeAll` 时限改为 120 秒。这个钩子为每个内置插件各运行一次接口生成器，在 macOS 运行器上超过了默认的 10 秒。
