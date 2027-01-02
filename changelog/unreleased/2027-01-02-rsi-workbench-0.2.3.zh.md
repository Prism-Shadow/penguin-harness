# 评估时不再用模型写的命令复制文件

- **Date:** 2027-01-02
- **Type:** fix
- **Scope:** `server`、`cli`、`desktop`
- **PR:** [#2657](https://github.com/Prism-Shadow/penguin-harness/pull/2657)

[English](2027-01-02-rsi-workbench-0.2.3.md)

内置的自进化工作台升级到 [`rsi-workbench` 0.2.3](https://github.com/Prism-Shadow/penguin-harness-rsi-platform/releases/tag/v0.2.3)。评估 Agent 时，负责评分的 Agent 此前用自己写的命令把每道题复制到新的 Workspace。这条命令里多一个空格（`cp -r <case>/statement / <workspace>/`），就会把整块磁盘（含密钥）复制到被测 Agent 工作的地方，直到磁盘写满。现在由工作台自己建立这个 Workspace。

## 细节

- 已安装该工作台的 Agent 会继续使用带有旧步骤的原有版本，直到你在该 Agent 的插件列表中更新它；更新不影响已有的 Benchmark 和评分。论文的自进化工具包请一并更新。
- 如果评估曾经写满磁盘，请检查该 Project 的 `agents/<agent>/workspaces/` 下是否有特别大的文件夹，并将其删除。
- 本次升级同时包含 0.2.2：Benchmark 页面或列表打开期间记下的评分，会在五秒内出现。
