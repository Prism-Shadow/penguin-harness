# Windows 安装程序在 UAC 提权后不再出现空白页或卡死

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2510](https://github.com/Prism-Shadow/penguin-harness/pull/2510)
- **Issue:** [#2502](https://github.com/Prism-Shadow/penguin-harness/issues/2502)

[English](2026-12-25-windows-installer-uac-wizard.md)

安装模式页被跳过时，Windows 安装程序现在会在程序文件夹页隐藏并阻止「上一步」。跨 UAC 校验数据目录期间，向导会禁用导航按钮、页面控件和窗口关闭按钮。

## 细节

- 因 UAC 提权或 `/allusers`、`/currentuser` 跳过安装模式页时，隐藏并禁用 `PHProgramPage` 上的「上一步」，并在 `PHProgramOnBack` 中拦截返回。
- 在 `PHProgramLeave` 和 `PHLeaveDataPage` 的交互式 `PHRunDataHelper Check` 期间加入 `PHWizardBusyBegin` 与 `PHWizardBusyEnd`，避免 `UAC_AsUser_Call` 泵送消息时重入导航或关闭操作。
- 为 `PHDataHelper` 中的 `powershell.exe` 传入 `-InputFormat None`，为 `Check` 调用增加 `/TIMEOUT=30000`。调用前清空 `$0` 与 `$4`，避免重复解压脚本，并在超时或启动失败时给出兜底提示。
- 交互式 `PHCheckExistingDataLocation` 失败时，在 `PHProgramLeave` 中改为 `Abort` 以停留在当前页。静默安装与自动更新仍以 `SetErrorLevel 2` 和 `Quit` 退出。
