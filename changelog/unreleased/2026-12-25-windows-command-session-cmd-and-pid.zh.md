# 修复 Windows `cmd.exe` 引号转义、PID 复用误杀与环境变量大小写冲突

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `core`

[English](2026-12-25-windows-command-session-cmd-and-pid.md)

Windows `cmd.exe` 命令会话现已启用 `windowsVerbatimArguments` 保留引号。进程退出后不再延迟执行 `taskkill`，并按大小写不敏感合并沙箱环境变量。

## 细节

- `session.ts` 新增 `prepareCommandSpawn`。直连 `cmd.exe /d /s /c` 时会补齐外层引号并按原样传参，保留内部双引号。
- Windows 的 `signalGroup` 新增 `!this.exited` 检查。不再挂起 1 秒延迟定时器，避免误杀复用 PID。
- `confined.env` 改为通过 `mergeEnvLayers` 合并，防止 Windows 下 `Path` 与 `PATH` 重复键。
- 在 `exec-session.test.ts` 新增单元测试。
