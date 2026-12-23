# 自进化工作台会显示每次已完成运行的评分

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `server`、`cli`、`desktop`、`web`
- **PR:** [#2412](https://github.com/Prism-Shadow/penguin-harness/pull/2412)

[English](2026-12-23-rsi-workbench-0.2.2.md)

内置的自进化工作台升级到 [`rsi-workbench` 0.2.2](https://github.com/Prism-Shadow/penguin-harness-rsi-platform/releases/tag/v0.2.2)。Benchmark 页面或列表打开期间记下的评分，会在五秒内出现；此前，打开着的页面可能漏掉已完成的运行，重新打开后才能看到评分。

## 细节

- 对话空闲但后台命令或子 Agent 仍在工作时，任务显示为进行中，不再显示为已完成。
- 已安装该工作台的 Agent 会继续使用原有版本，直到你在该 Agent 的插件列表中更新它；更新不影响已有的 Benchmark 和评分。
- 「让 Agent 变得更好」的浏览器测试在读取评分前不再重新打开 Benchmark。
