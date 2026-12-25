# Windows 远程安装失败时不再被 `del /q` 掩盖退出码

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `machine`

[English](2026-12-25-windows-remote-install-exit-code.md)

远程安装 Windows 节点时，PowerShell 安装脚本失败现在会返回非零退出码。末尾的 `del /q` 不再把退出状态重置为 0。

## 细节

- `commands.ts` 改用 `&&` 与 `||` 删除临时脚本，并分别 `exit /b 0` 和 `exit /b 1`。成功与失败都会清理脚本，同时保留失败状态。
- 更新 `machines.test.ts` 与 `machines-push.test.ts` 的命令断言。
