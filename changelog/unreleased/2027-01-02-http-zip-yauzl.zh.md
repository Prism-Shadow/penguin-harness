# 将 ZIP 上传解析统一收敛至异步 yauzl 并删除手写解析器

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/http`, `library/plugin`, `library/agent`, `library/workbench`
- **PR:** [#2652](https://github.com/Prism-Shadow/penguin-harness/pull/2652)

[English](2027-01-02-http-zip-yauzl.md)

删除 `@prismshadow/penguin-library-http/zip-entries`（`specialEntries`）中的手写 EOCD / Central Directory 二进制解析器，并将 `library/http`、`library/plugin`、`library/agent`、`library/workbench` 的所有 ZIP 上传解压路径统一替换为单一异步流式 `yauzl` 实现（`readZipEntries`、`specialEntries`、`zipFirstTopDirectory`、`unzipBounded`）。

上传归档现已通过同一解析器单遍完成 ZIP64 目录解析、Unix 符号链接与特殊文件拒收、local header 签名与越界校验、流式解压上限控制及中心目录 CRC-32 校验，消除双解析器差异。
