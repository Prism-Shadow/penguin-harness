# 使用 adm-zip 替代自研 ZIP Central Directory 解析器

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/http`
- **PR:** [#2093](https://github.com/Prism-Shadow/penguin-harness/pull/2093)

[English](2027-01-02-http-zip-adm-zip.md)

使用成熟库 `adm-zip` 替换 `@prismshadow/penguin-library-http/zip-entries`（`specialEntries`）中的手写 EOCD / Central Directory 二进制解析器，并将 `@prismshadow/penguin-library-http/skill-import-limits`（`unzipBounded`）统一收敛至同一解析器。

`specialEntries` 现已完整支持 ZIP64 归档（含 `0xffffffff` 哨兵偏移量）中的 Unix 符号链接与特殊文件检测，并在遇到损坏或歧义的 Central Directory 时以 `400` `HttpError` 显式拒收，不再静默放行。
