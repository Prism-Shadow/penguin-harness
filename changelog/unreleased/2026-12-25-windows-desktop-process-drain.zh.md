# 修复 Windows 更新清场进程枚举与 `taskkill` 误判权限拒绝

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`

[English](2026-12-25-windows-desktop-process-drain.md)

Windows 更新前清场现改用 System32 PowerShell，并清空 `PSModulePath`。路径匹配会先去掉 `\\?\` 前缀，`taskkill` 临时错误不再误报为权限拒绝。

## 细节

- `process-table.ts` 改用绝对路径调用 PowerShell 5.1，并清除各类大小写的 `PSModulePath`。查询启用 `-InputFormat None` 与 `Stop` 错误策略，同时去除 `\\?\` 前缀。
- `process-signals.ts` 改用 System32 的 `taskkill.exe`。非 128 错误回退 `signalProcess(pid, "SIGKILL")`，仅真实 `EPERM` 才返回 `"denied"`。
- 在 `process-table.test.ts` 更新并补充单元测试。
