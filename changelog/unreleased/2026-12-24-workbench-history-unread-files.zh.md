# 应用的文件读不出来时，历史不再把它记为已删除

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/workbench`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2452](https://github.com/Prism-Shadow/penguin-harness/pull/2452)

[English](2026-12-24-workbench-history-unread-files.md)

以前，如果加载应用时恰好有文件读不出来，应用的历史就会记录一个缺少该文件的版本，好像是你删除了它；恢复到这个版本，文件就会被移除。现在不再记录这样的版本。

## 细节

- 编辑器保存文件时，文件可能会短暂消失。服务器会在 350 毫秒内最多再读三次。
- 如果仍然读不出来，应用照常加载，但不记录版本，服务器日志会写明是哪个文件。下一次能读全所有文件的加载会记录版本。
- 加载应用列表时，如果其中一个应用恰好被移除，列表会照常显示其他应用；以前整个列表都会加载失败。
