# 随附插件启用后仍在列表里

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `library/plugin`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[English](2026-12-29-shipped-plugin-stays-listed.md)

Penguin 随附的插件启用后，仍以自己的名称列在插件列表里。启用的插件改从 `<root>/plugins/` 加载后，那里的副本曾被当成管理员安装的插件：有的从列表里消失，有的提示更新，新建的 Project 也拿不到它们附带的初始文件。
