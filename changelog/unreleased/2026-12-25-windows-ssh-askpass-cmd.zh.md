# 修复 Windows SSH `askpass.cmd` 命令注入、空提示与编码问题

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `machine`

[English](2026-12-25-windows-ssh-askpass-cmd.md)

Windows SSH 密码助手 (`askpass.cmd`) 改为通过延迟展开 `!cmdcmdline!` 读取提示，不再使用 `%~1`。脚本同时切换 UTF-8 输出，并兼容空提示。

## 细节

- `ssh-passwords.ts` 改用 `!cmdcmdline!` 与 `*askpass.cmd=` 读取提示，不再使用 `%~1`。远程 SSH 提示中的引号与元字符无法注入命令。
- 提示词检查外层增加 `if defined question`，末尾显式 `exit /b 0`。空提示或无控制台的 `chcp` 不会误返回退出码 1。
- 新增 `chcp 65001 >nul 2>&1`，避免非 ASCII 密码按 OEM 代码页乱码。
- `library/machine/test/machines.test.ts` 新增回归测试。
