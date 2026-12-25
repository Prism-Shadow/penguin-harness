# Windows 安装程序在 UAC 提权后不再出现空白页或卡死

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`
- **Issue:** [#2502](https://github.com/Prism-Shadow/penguin-harness/issues/2502)

[English](2026-12-25-windows-installer-uac-wizard.md)

在 Windows 安装向导因 UAC 提权或 `/allusers`、`/currentuser` 参数跳过安装模式页时，程序文件夹页现在会隐藏并阻止「上一步」按钮；跨 UAC 校验数据目录期间，向导会禁用导航按钮、页面控件和窗口关闭按钮。

## 细节

- 在安装模式页被跳过时，隐藏并禁用 `PHProgramPage` 上的「上一步」按钮，并在 `PHProgramOnBack` 中拦截返回操作，避免首页点击「上一步」关闭安装程序或销毁页面控件。
- 在 `PHProgramLeave` 和 `PHLeaveDataPage` 执行交互式 `PHRunDataHelper Check` 期间加入忙碌保护（`PHWizardBusyBegin` / `PHWizardBusyEnd`），防止 `UAC_AsUser_Call` 泵送窗口消息时重入「下一步」、「上一步」、「取消」或关闭窗口。
- 为 `PHDataHelper` 中的 `powershell.exe` 添加 `-InputFormat None`，为 `Check` 调用增加 `/TIMEOUT=30000`，在 `UAC_AsUser_Call` 前清空结果寄存器，避免重复解压脚本，并在超时或调用失败时提供兜底提示。
- 将 `PHProgramLeave` 中交互式 `PHCheckExistingDataLocation` 失败时的行为改为停留在程序文件夹页（`Abort`），静默安装与自动更新路径继续以 `SetErrorLevel 2` 退出（`Quit`）。
