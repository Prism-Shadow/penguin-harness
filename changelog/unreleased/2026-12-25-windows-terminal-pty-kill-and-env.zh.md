# 修复 Windows 终端 PTY 带信号关闭失败、环境变量大小写重复与 `~\` 路径展开

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `terminal`

[English](2026-12-25-windows-terminal-pty-kill-and-env.md)

Windows 终端调用 `kill(signal)` 不再因 `node-pty` 抛错而无法终止进程。环境变量现按大小写不敏感去重，同时支持 `~\` 主目录展开。

## 细节

- `session.ts` 新增 `killPtyProcess`。Windows 上不传 POSIX 信号参数，避免 `WindowsTerminal.kill` 抛错后被吞掉导致进程残留。
- `session.ts` 与 `shell-startup.ts` 按大小写不敏感合并 Windows 环境变量。所有大小写拼写的 `NODE_OPTIONS` 都会被清除。
- `session.ts` 的 `expandHomePath` 在 Windows 下支持展开 `~\...` 路径。
- 在 `library/terminal/test/terminal.test.ts` 新增单元测试。
