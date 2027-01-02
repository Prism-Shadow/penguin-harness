# Windows 数据目录页支持返回保留输入、修复布局与跨 UAC 读取并补充繁体中文文案

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2513](https://github.com/Prism-Shadow/penguin-harness/pull/2513)

[English](2026-12-25-windows-data-page-ux.md)

Windows 安装程序的数据目录页现在会在返回后保留用户选择和输入路径，并拉开输入框与「浏览」按钮的间距。它也会跨 UAC 读取原用户指针、去除 BOM 与换行，并补充繁体中文 (`zh-TW`) 文案。

## 细节

- 新增 `PHDataOnBack` (`${NSD_OnBack}`) 与 `$PHDataDraft`、`$PHDataUseOther`，从程序文件夹页返回 `PHShowDataPage` 时恢复单选状态和输入路径。
- 将 `x=12u` 处 `PHDataEdit` 的宽度由 `73%` 改为 `71%`，与 `x=77%` 的浏览按钮保持间距，并检查 `nsDialogs::Create 1018` 的 `error` 返回值。
- 拆出 `PHReadCurrentDataPointer` 并在提权时通过 `UAC_AsUser_Call` 调用，确保跨账户 UAC 读取原用户的 `.penguin\windows-data-location`。同时跳过 UTF-16LE BOM (`0xFF 0xFE`) 并去除尾部 `\r` 与 `\n`。
- 为 `windows-installer.nsh` 与 `windows-data-directory.nsh` 的自定义页面和提示补充繁体中文 (`1028`) 文案。
