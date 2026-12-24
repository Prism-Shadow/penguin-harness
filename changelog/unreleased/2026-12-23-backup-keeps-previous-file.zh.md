# 备份失败时不再删掉原来的备份

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `backup`, `docs`
- **PR:** [#2461](https://github.com/Prism-Shadow/penguin-harness/pull/2461)

[English](2026-12-23-backup-keeps-previous-file.md)

`penguin backup … --out <file>` 指向已有的备份、新的下载又没有完成时，原来的文件会保留。

## 细节

- 新备份先以临时文件名下载到同一文件夹并检查，通过后才换成正式文件名。以前一开始就覆盖原来的备份，下载中断后还会把它删掉。
