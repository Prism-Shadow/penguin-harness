# 刚回到模型页时保存的修改不再丢失

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `library/model`, `web`
- **PR:** [#2088](https://github.com/Prism-Shadow/penguin-harness/pull/2088)

[English](2026-12-30-models-late-read.md)

回到模型页时会重新读取模型表。如果在较慢的读取结果返回之前就保存了修改，页面会被旧值覆盖，下一次保存又会把旧值写回去。现在，保存之前发出的读取结果会被丢弃。
