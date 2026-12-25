# 构建应用时，每个插件和接口表只生成一次

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `scripts`, `server`, `cli`, `desktop`, `plugins`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2379](https://github.com/Prism-Shadow/penguin-harness/pull/2379)

[English](2026-12-23-build-only-what-changed.md)

在一台空闲的 4 核 Linux 机器上，构建并打包应用从 515 秒降到 229 秒。其中一半以上来自安装镜像，它从 169 秒降到 13 秒：它直接使用各个包刚刚构建好的插件和接口表，不再重新生成。

- **插件**现在一起构建、并行打包。每个插件的包都会保留，因此只改一个插件时只构建这一个：从 104 秒降到 9 秒。
- **接口表和插件文档**只在所依据的文件发生变化时才重新生成。服务器和 CLI 的接口表只读取 library 的源码，不再读取仓库里的所有源文件。

Computer Use 的构建设置有改动，因此版本升至 0.1.7，功能不变。

比较的是文件内容，而不是日期。如需全部重新构建，删除 `node_modules/.cache/penguin-plugins` 和 `node_modules/.cache/penguin-tables`。
