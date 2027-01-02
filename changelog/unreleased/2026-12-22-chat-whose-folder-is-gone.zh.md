# 文件夹被删除的对话会说明情况并给出下一步

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `server`
- **PR:** [#2517](https://github.com/Prism-Shadow/penguin-harness/pull/2517), [#2400](https://github.com/Prism-Shadow/penguin-harness/pull/2400)

[English](2026-12-22-chat-whose-folder-is-gone.md)

对话所在的文件夹不存在时，输入框上方会一直有一行说明是哪个文件夹，悬停可看到完整路径。「在其他文件夹新建对话」会打开文件夹选择，并把输入框里的文字、引用、Skill 和文件带到新对话。此前发送后只出现一条几秒后消失的英文提示，也没有下一步。

## 细节

- 打开对话时就会显示，不必等到发送；文件夹恢复后自动消失。组织的工位里没有按钮，因为它的文件夹由组织架构决定。
- 没有权限读取的文件夹，或在没有连接的磁盘上的文件夹，不会被说成已不存在。「文件浏览」面板说明同样的情况，此前会显示内部错误。
- `POST /api/sessions/:id/files/stat` 返回 `workspaceTrouble`（`missing`、`locked` 或 `unplugged`），因文件夹被拒绝的消息也在 `details` 里带上它。文件相关的接口除 `workspace_missing` 外，还会返回 404 `workspace_locked` 或 `workspace_unplugged`。
