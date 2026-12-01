# 导入的模型带上它的对话框承诺的上下文默认值

- **Date:** 2026-12-02
- **Type:** fix
- **Scope:** `web`, `library/model`
- **PR:** [#2020](https://github.com/Prism-Shadow/penguin-harness/pull/2020)
- **Issue:** [#2019](https://github.com/Prism-Shadow/penguin-harness/issues/2019)

[English](2026-12-02-imported-context-default.md)

通过导入端点整个模型列表来添加分组（[#368](https://github.com/Prism-Shadow/penguin-harness/pull/368)）时，每一行都是裸写的：`contextWindow` 留空，而这条路径不经过添加模型对话框的保存，给留空的自定义模型填 1,000,000 token 默认值的逻辑因此从未运行。落盘的条目于是完全没有 `context_window` —— 而所有读未知窗口的地方都回落到 128000 的假设：编辑器右侧的上下文圆环把模型读成 128k，压缩推导把种子阈值压到 112000，大窗口的导入模型比手工添加的同一模型早压缩约 9 倍，而编辑对话框的占位提示一直写着「留空按 1000000 计」。

现在默认值直接写在行上：`importedRow` 填入 `CUSTOM_CONTEXT_DEFAULT`，它搬进了自己的模块，摆在添加自定义模型的两条路径旁边，导入与对话框因此不会各走各的。定价与显示名依旧留空 —— 那些是手工维护的字段，而这个默认值是应用自己的，不是从端点拿来的数字。
