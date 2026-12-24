# Electron 测试插件可以安装了

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `plugins`, `server`, `cli`, `desktop`

[English](2026-12-24-electron-testing-in-library.md)

桌面应用里原本就列出了「Electron 测试」，但给 Agent 安装它没有任何效果。现在它在桌面应用、服务端和 CLI 的插件库里，安装后 Agent 就有它的 Skill。任何 Agent 都不会默认带上它。说明里写明了它需要 PenguinHarness 源码和 Playwright。

服务端和 CLI 从现在起都带上这个插件：下载多约 270 KB，磁盘上多占约 1.1 MB。不包含 Playwright。
