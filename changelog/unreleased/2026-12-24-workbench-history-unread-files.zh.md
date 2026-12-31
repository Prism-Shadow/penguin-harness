# 应用的文件读不出来时，历史不再把它记为已删除

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/workbench`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2452](https://github.com/Prism-Shadow/penguin-harness/pull/2452), [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519)

[English](2026-12-24-workbench-history-unread-files.md)

以前，如果加载应用时恰好有文件读不出来，应用的历史就会记录一个缺少该文件的版本，好像是你删除了它；恢复到这个版本，文件就会被移除。现在不再记录这样的版本。

应用照常加载，服务器日志会写明是哪个文件。等所有文件都能读出，或者删掉读不出来的那个文件后，版本就会记录下来。在此之前不能恢复到以前的版本，也不能上传覆盖这个应用，因为当前的文件还不在任何版本里，会因此丢失。提示会写明是哪个文件。
