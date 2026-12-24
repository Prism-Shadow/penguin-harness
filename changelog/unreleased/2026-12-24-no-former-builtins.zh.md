# 插件市场不再提供已退役的 Git 插件

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `plugin`

[English](2026-12-24-no-former-builtins.md)

「Agent State 原生 Git」已由 gitoxide 引擎和 Git 命令行两个插件取代。仍带有它的插件来源会把它连同「安装」按钮一起列出来，但这个版本已经用不到它。现在只有有人手动装过它的服务端才会列出它，方便在那里卸载。

桌面应用自带的 Electron 测试插件现在显示名称、说明和图标，不再只显示包名。
