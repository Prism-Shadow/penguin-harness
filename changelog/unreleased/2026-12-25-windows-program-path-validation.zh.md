# 加固 Windows 安装程序的程序目录校验与 UNC 路径处理

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`

[English](2026-12-25-windows-program-path-validation.md)

Windows 安装程序现在在 NSIS 路径校验与 `windows-data/Setup.ps1` 之间统一了盘符校验、同名文件检测、系统目录保护以及 UNC 程序目录处理。

## 细节

- 更新 `packages/desktop/build/windows-program-directory.nsh` 中的 `PHNormalizePath`：去除首尾空白、支持盘符路径中的正斜杠、通过 `PathGetDriveNumberW` 校验 ASCII 盘符字母，并拒绝三反斜杠 UNC 前缀。
- 更新 `packages/desktop/build/windows-installer.nsh` 中的 `PHProgramTargetAvailable`：通过 `GetFileAttributesW` 拒绝指向已存在文件的路径，禁止直接安装到系统或用户根目录，并在由当前用户切换为本机所有用户安装时允许复用已登记的 `HKCU` 安装目录。
- 更新 `PHCheckOldTarget`：去除 `InstallLocation` 外层引号、解析不带引号的 `UninstallString` 参数、从与 `UninstallString` 相同的卸载注册表键读取 `DisplayVersion`、保留 `$OUTDIR`，并为 `powershell.exe` 添加 `-InputFormat None`。
- 更新 `packages/desktop/build/windows-data/Setup.ps1`，允许与安装向导一致的 UNC 程序子目录，同时继续拒绝裸共享根目录并保持用户数据目录仅限本地盘符路径。
- 扩充了 `packages/desktop/test/nsis/program-paths.nsi` 与 `packages/desktop/test/windows-data-location.ps1` 的测试用例。
