# 并行下载插件

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `library/plugin`, `server`
- **PR:** [#2309](https://github.com/Prism-Shadow/penguin-harness/pull/2309)

[English](2026-12-18-concurrent-plugin-installs.md)

服务端支持并行下载多个插件的发布包。没有安装 npm 的机器也可以并行从注册表下载插件。取消正在下载或排队安装的插件，不会中断其他安装。

服务端按顺序写入共享插件库、同一 Project 的部署表和同一 Agent 的插件配置。同时给一个 Agent 安装两个插件时，两者的 MCP 服务都会保留。
