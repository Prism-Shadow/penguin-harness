# Harness Map 按 Token 计算上下文

- **Date:** 2026-12-31
- **Type:** feature
- **Scope:** `docs`, `landing`, `cli`
- **PR:** [#2620](https://github.com/Prism-Shadow/penguin-harness/pull/2620)

[English](2026-12-31-map-tokens.md)

[Harness Map](https://penguin.ooo/map/) 上的 CLI 与 Skill 两棵树，连同默认系统提示词和其中的 Skill 列表，改为计算 Token 数，不再计算字符数。

## 细节

- Token 数由开源包 `gpt-tokenizer` 按 `o200k_base` 分词得出。各模型有自己的分词器，实际数量会有出入；页面在单位上标明所用的编码，Markdown 文本在四棵树前标明。这个包只是文档站的开发依赖，不会进入页面，也不会进入发布的包。
- `packages/docs/map/cli-help.json` 改为保存 Token 数；核对它的 CLI 测试和写入它的 `help-size -u` 不变。
- 项目代码仍按行数计算，数据文件仍按磁盘空间计算；各份文档的长度上限仍按字符计算。
