# 插件库刷新后继续安装到 Agent

- **Date:** 2026-12-18
- **Type:** fix
- **Scope:** `library/plugin`, `web`
- **PR:** [#2279](https://github.com/Prism-Shadow/penguin-harness/pull/2279)

[English](2026-12-18-plugin-library-refresh.md)

多个插件同时下载完成时，每项安装都会重新读取插件库，再把插件添加到选定的 Agent。读取失败后会自动重试。若等待超时，点击「重试」会从添加到 Agent 这一步继续，无需重新下载插件包。
