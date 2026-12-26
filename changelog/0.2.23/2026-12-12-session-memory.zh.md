# 对话中的记忆面板只列出与本 Session 相关的记忆

- **Date:** 2026-12-12
- **Type:** fix
- **Scope:** `packages/core`, `library/agent`, `library/session`, `packages/web`, `packages/ui`
- **PR:** [#2144](https://github.com/Prism-Shadow/penguin-harness/pull/2144)

[English](2026-12-12-session-memory.md)

对话中的记忆面板现在列出用户记忆、本 Session 所在 Workspace 的记忆，以及对话改动过的其他作用域，一次请求取回。Agent 设置页的记忆标签页仍列出全部作用域。编辑草稿在标题与文件名不同时注明文件名。

导入在写入任何主题之前先检查 `MEMORY.md` 是否为可读的文件；新建的索引不含被跳过的记忆。记忆视图去掉带引号标题的引号，正文不再重复显示文件头；记忆更新卡片能识别大小写不同的 Windows 路径。

Git 关联工作树中的目录现在与主工作树中的同一目录共享记忆。此前在工作树中保存的记忆会一次性并入主工作树，见[向后兼容](2026-12-15-backward-compatibility.zh.md)。
