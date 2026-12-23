# 从 Microsoft Store 安装 WSL 后，Agent 命令不再跑进 WSL

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2459](https://github.com/Prism-Shadow/penguin-harness/pull/2459)

[English](2026-12-23-store-wsl-bash.md)

在 Windows 上为命令选择 shell 时，跳过 Microsoft Store 版 WSL 放进 PATH 的 `bash`。

## 细节

- 把 `%LOCALAPPDATA%\Microsoft\WindowsApps\bash.exe` 认作 WSL 启动器，和 Windows 系统目录里的那份一样。命令改用自带的 shell 或 PowerShell，不再进入路径和程序都不同的 Linux 发行版。
- PATH 里排在前面的 Git for Windows `bash`，以及 `PENGUIN_SHELL` 指定的 shell，仍然照常使用。
