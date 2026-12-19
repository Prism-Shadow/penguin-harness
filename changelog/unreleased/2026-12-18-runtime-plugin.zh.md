# 使用 Linux x64 运行时插件准备指定版本的发布产物

- **Date:** 2026-12-18
- **Type:** process
- **Scope:** `scripts`, `runtime`

[English](2026-12-18-runtime-plugin.md)

发布工具现在可以将 Node.js 24 或更高版本与引导入口一起打包为 Linux x64 运行时插件。即使系统没有安装 Node.js，也能在空目录中准备发布产物。

引导入口按清单校验 SHA-512 摘要并复用已通过校验的下载。它不选择当前 Home，不切换正在运行的服务器，也不改变默认安装方式。
