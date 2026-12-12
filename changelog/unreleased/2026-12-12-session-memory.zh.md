# 聊天中的记忆列表只加载当前会话涉及的记忆

- **Date:** 2026-12-12
- **Type:** fix
- **Scope:** `packages/core`, `library/agent`, `library/session`, `packages/web`, `packages/ui`
- **PR:** [#2144](https://github.com/Prism-Shadow/penguin-harness/pull/2144)

[English](2026-12-12-session-memory.md)

聊天面板一次请求就能列出用户记忆、当前工作区的记忆和会话中改动过的其他记忆。Agent 设置页仍可查看所有工作区。编辑记忆时，标题和文件名不同的草稿会附上文件名。

导入前会检查 `MEMORY.md` 是否可读。跳过已有记忆时，新建的索引会排除这些条目。修复了标题中多余的引号、正文重复显示文件头和 Windows 路径大小写导致的记忆更新遗漏。

同一 Git 仓库的关联工作树开始与主工作树共享对应目录的记忆。旧工作树的独立记忆保留在原处，可在 Agent 设置页导出并导入主工作树。
