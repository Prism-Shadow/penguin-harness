# 任务管理器的总花费改为按用户选择的货币显示

- **Date:** 2026-12-04
- **Type:** fix
- **Scope:** `web`, `web-plugin`, `task-manager`
- **PR:** [#2053](https://github.com/Prism-Shadow/penguin-harness/pull/2053)

[English](2026-12-04-task-manager-currency.md)

任务管理器页面的总花费改为跟随设置里的显示货币，与 Web App 中其他花费一致。此前它总是以美元显示：选了人民币时，本机总花费 $1.50 显示为 `$1.50`，而应用其他地方显示 `¥10.50`。总花费的小数位也与应用其他地方一致：`$150.00` 显示为 `$150`，`$0.50` 显示为 `$0.5000`，低于千分之一美元的总花费保留四位有效数字，例如 `$0.0000123`，不再显示成 `$0.0000`。

插件的 Web 部分可以通过 `@prismshadow/penguin-web-plugin` 的 `useFormatMoney()` 用同样的方式格式化金额，货币切换时调用方会重新渲染。
