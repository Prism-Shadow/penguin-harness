# 加固 Windows 安装程序的程序目录校验与 UNC 路径处理

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2512](https://github.com/Prism-Shadow/penguin-harness/pull/2512)

[English](2026-12-25-windows-program-path-validation.md)

Windows 安装程序现在在 NSIS 路径校验与 `windows-data/Setup.ps1` 之间统一了盘符校验、同名文件检测、系统目录保护和 UNC 程序目录处理。

## 细节

- 在 `packages/desktop/build/windows-program-directory.nsh` 的 `PHNormalizePath` 中，去除首尾空白、支持盘符路径正斜杠、通过 `PathGetDriveNumberW` 校验 ASCII 盘符字母，并拒绝三反斜杠 UNC 前缀。
- 在 `packages/desktop/build/windows-installer.nsh` 的 `PHProgramTargetAvailable` 中，通过 `GetFileAttributesW` 拒绝同名文件并拦截系统或用户根目录。由当前用户切换为本机所有用户安装时，允许复用已登记的 `HKCU` 目录。
- 在 `PHCheckOldTarget` 中，去除 `InstallLocation` 外层引号、解析不带引号的 `UninstallString` 参数、从匹配的卸载键读取 `DisplayVersion`、保留 `$OUTDIR`，并为 `powershell.exe` 传入 `-InputFormat None`。
- 在 `packages/desktop/build/windows-data/Setup.ps1` 中，接受与安装向导一致的 UNC 程序子目录，继续拒绝裸共享根目录，并保持用户数据目录仅限本地盘符路径。
- 扩充了 `packages/desktop/test/nsis/program-paths.nsi` 与 `packages/desktop/test/windows-data-location.ps1`。
