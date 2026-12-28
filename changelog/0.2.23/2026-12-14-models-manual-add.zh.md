# 模型：端点列不出模型时可直接填写模型 ID

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2203](https://github.com/Prism-Shadow/penguin-harness/pull/2203)
- **Issue:** [#2193](https://github.com/Prism-Shadow/penguin-harness/issues/2193)

[English](2026-12-14-models-manual-add.md)

模型库「新增分组 › 导入模型」在获取不到模型列表时不再走进死路。协议无法列出模型、请求失败或列表里没有可用的 id 时，弹窗会说明原因，并指向字段下方出现的**模型 ID** 输入框：每行填一个 id，可先对第一个 id 点**测试连通性**，再点**添加 {n} 个模型**。保存方式与导入相同：base URL、API key 与协议作为分组设置写入一次，条目跟随分组，之后与导入的模型一样可以编辑、测试和删除。**获取模型列表**仍留在添加按钮旁，可以重新获取。
