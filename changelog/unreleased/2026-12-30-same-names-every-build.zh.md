# 同样的源码，每次构建得到同样的文件

- **Date:** 2026-12-30
- **Type:** process
- **Scope:** `scripts`, `packages`, `library`, `plugins`

[English](2026-12-30-same-names-every-build.md)

用同样的源码构建两次 core 或某个库，共享代码块的文件名可能不同，因为 tsup 列出入口文件的顺序不固定。打包了 core 的插件因此被当成有改动：打包桌面应用时，`backup` 会再构建一次，应用里的副本与源码目录里的不一致。现在，有多个入口的包会为每个入口命名（`scripts/named-entries.mjs`），一项测试保证新增的包不会再把入口列表直接交给 tsup。
