# 修复 Windows WSL 沙箱提权空格路径、安装卡死、UTF-16LE 错误输出与挂载盘崩溃

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `sandbox-wsl`

[English](2026-12-25-windows-sandbox-wsl.md)

Windows WSL 沙箱现在支持含空格路径的 UAC 提权，安装失败必定写入退出码。同时修复 `wsl.exe` 的 UTF-16LE 错误解码，并跳过未挂载盘符。

## 细节

- `tasks.ts` 改用绝对路径调用 PowerShell，并给参数单串加引号。含空格目录或用户名不再导致提权失败。
- `install-wsl.ps1` 增加 `-ErrorAction Stop` 与空退出码兜底。启动失败也会写入数字退出码，不再卡死。
- `launch.ts` 新增 `stderrNoticeFilter`。按字节识别 UTF-16LE 与 UTF-8，正确过滤通知并保留中文报错。
- `profile.ts` 改用 `--ro-bind-try` 挂载盘符。未挂载网络盘或云盘不再导致 `bwrap` 崩溃。
- 在 `profile.test.ts` 中更新并新增单元测试。
