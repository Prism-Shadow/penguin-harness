# 每轮首次启动子智能体都会打开智能体面板

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `session`, `web`
- **PR:** [#2631](https://github.com/Prism-Shadow/penguin-harness/pull/2631)

[English](2027-01-01-subagent-panel-opens-every-time.md)

一轮对话首次启动子智能体时，智能体面板会自动打开。页面繁忙时，它有时整轮都不打开，现在每次都会打开。

## 细节

- 每轮仍只自动打开一次。手动关闭后，到下一轮才会再次自动打开。
