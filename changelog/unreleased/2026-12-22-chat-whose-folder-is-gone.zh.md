# 文件夹被删除的对话会说明情况并给出下一步

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `server`

[English](2026-12-22-chat-whose-folder-is-gone.md)

对话所在的文件夹不存在时，输入框上方会一直有一行说明是哪个文件夹，悬停可看到完整路径。「在其他文件夹新建对话」会打开文件夹选择，并把输入框里的文字、Skill 和文件带到新对话。此前发送后只出现一条英文提示，路径被截断，几秒后消失，也没有下一步。

## 细节

- 打开对话时就会显示，不必等到发送；对话打开期间文件夹被删除时，回到窗口或消息被拒绝时就会显示。文件夹恢复后自动消失。
- 没有权限读取的文件夹，或在没有连接的磁盘上的文件夹，不会被说成已不存在，提示会说明是哪一种。
- 对话的文件夹不能更换，所以下一步是新建对话。原来的对话仍可阅读。
- 文件夹本身不能使用时，`POST /api/sessions/:id/files/stat` 返回 `workspaceTrouble`（`missing`、`locked` 或 `unplugged`）。恢复这样的对话会以 `workspace_missing`、`workspace_locked` 或 `workspace_unplugged` 拒绝，不再是 `session_unrecoverable`。
- 「文件浏览」面板用界面语言说明同样的情况。

## 兼容性

对话的文件夹不能使用时，API 客户端原先收到的 `session_unrecoverable` 变为上面三个错误码之一，状态码仍是 409。本仓库中没有代码依赖原来的错误码，`session_unrecoverable` 的其他情形不变。
