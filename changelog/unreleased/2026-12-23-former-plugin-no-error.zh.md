# 更新后，旧版本的 Git 插件不再显示为错误

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `library/plugin`

[English](2026-12-23-former-plugin-no-error.md)

旧版本会在每个 Project 里列入 `agent-state-git`。这个插件已不再随 PenguinHarness 提供，更新后插件页会提示它没有安装在这台机器上，而用户对此无能为力。现在插件页和日志都不再提它。Project 仍保留这一条目，因此用旧版本打开同一份数据时，插件照常可用。
