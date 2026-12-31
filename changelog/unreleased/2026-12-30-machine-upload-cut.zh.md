# 向其他机器上传文件中途停止时，不再影响服务器

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `library/machine`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[English](2026-12-30-machine-upload-cut.md)

向已连接的机器上传文件时，如果上传中途停止，服务器会结束与该机器之间的传输并继续正常工作，也不会因此将该机器报告为无法访问。
