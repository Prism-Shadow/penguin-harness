# 构建应用时不再生成类型声明

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `scripts`, `packages`, `library`, `plugins`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2379](https://github.com/Prism-Shadow/penguin-harness/pull/2379)

[English](2026-12-22-javascript-only-builds.md)

`PENGUIN_BUILD_JS_ONLY=1` 现在对每个包都生效，而不只是服务器：打开后只生成应用需要的 JavaScript，不生成声明文件。在一台空闲的 4 核 Linux 机器上，加上插件和接口表只生成一次的改动，构建所有包从 325 秒降到 193 秒，处理器时间从 782 秒降到 493 秒。接口表和插件文档改为从源码读取其他包的类型，因此不需要声明文件，也不会显示上一次构建留下的类型。一项测试保证新增的包不会漏掉这个开关。

不打开开关时，构建写出的文件与以前相同。用它构建之后，要先完整运行一次 `pnpm build`，才能运行 `pnpm typecheck`。
