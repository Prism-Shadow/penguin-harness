# 报错只是提到识图模型的名字时，检测不再改动识图支持

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `project`
- **PR:** [#2457](https://github.com/Prism-Shadow/penguin-harness/pull/2457)

[English](2026-12-23-vision-detect-model-names.md)

报错里只是带有含 `vision` 或 `multimodal` 的名字时，识图支持旁边的**检测**不再关掉识图。

## 细节

- 只有句子本身在拒绝时，例如 `This model does not support vision`，才把 `vision`、`multimodal` 和 `modality` 当作拒绝。以前 `llama-3.2-90b-vision-preview` 这类模型遇到已下线、模型不存在或限流，都会被报成不支持识图。
- 服务商不认密钥时，不论报错写了什么都报告为检测失败。
