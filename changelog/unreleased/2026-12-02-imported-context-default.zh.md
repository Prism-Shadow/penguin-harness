# 导入的模型带上它的对话框承诺的上下文默认值

- **Date:** 2026-12-02
- **Type:** fix
- **Scope:** `web`, `library/model`
- **PR:** [#2020](https://github.com/Prism-Shadow/penguin-harness/pull/2020)
- **Issue:** [#2019](https://github.com/Prism-Shadow/penguin-harness/issues/2019)

[English](2026-12-02-imported-context-default.md)

在新增分组弹窗里导入端点模型列表（[#368](https://github.com/Prism-Shadow/penguin-harness/pull/368)）所添加的模型，上下文窗口改为写入 1,000,000 Token，与添加模型弹窗为留空的自定义模型写入的默认值一致。此前导入的条目完全没有 `context_window`，输入框旁的上下文圆环与压缩都按未知窗口的 128000 假定来读。定价与显示名照旧留空。此前已导入的条目保持原样；在其编辑弹窗里保存一次即填入默认值。
