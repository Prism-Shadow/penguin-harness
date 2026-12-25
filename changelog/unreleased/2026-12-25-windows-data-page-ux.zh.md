# Windows 数据目录页支持返回保留输入、修复布局与跨 UAC 读取并补充繁体中文文案

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`

[English](2026-12-25-windows-data-page-ux.md)

Windows 安装程序的数据目录页现在会在点击「上一步」返回后保留用户的选项和输入路径，分离输入框与「浏览」按钮，跨 UAC 读取原用户的数据目录指针并去除 BOM 与换行符，同时为自定义安装页补充了繁体中文（`zh-TW`）文案。

## 细节

- 新增 `PHDataOnBack`（`${NSD_OnBack}`）与草稿状态（`$PHDataDraft` / `$PHDataUseOther`），从数据目录页返回程序文件夹页再前进回来时会恢复单选状态和输入的路径。
- 将 `PHDataEdit` 位于 `x=12u` 处的宽度由 `73%` 调整为 `71%`，与 `x=77%` 处的浏览按钮保持间距，并检查 `nsDialogs::Create 1018` 的错误返回值。
- 拆出 `PHReadCurrentDataPointer` 并在提权实例中通过 `UAC_AsUser_Call` 调用，确保跨账户 UAC 提权时读取原用户而非管理员账户的 `.penguin\windows-data-location`，并跳过 UTF-16LE BOM（`0xFF 0xFE`）及尾部 `\r`/`\n`。
- 为 `windows-installer.nsh` 与 `windows-data-directory.nsh` 中的自定义向导页面和提示消息补充繁体中文（`1028`）文案。
