# 文件夹被删除的对话会说明情况并给出下一步

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `server`
- **PR:** [#2517](https://github.com/Prism-Shadow/penguin-harness/pull/2517), [#2400](https://github.com/Prism-Shadow/penguin-harness/pull/2400)

[English](2026-12-22-chat-whose-folder-is-gone.md)

对话所在的文件夹不存在时，输入框上方会一直有一行说明是哪个文件夹，悬停可看到完整路径。「在其他文件夹新建对话」会打开文件夹选择，并把输入框里的文字、引用、Skill 和文件带到新对话。此前发送后只出现一条几秒后消失的英文提示，也没有下一步。

## 细节

- 打开对话时就会显示，不必等到发送；对话打开期间文件夹被删除时，回到窗口或消息被拒绝时就会显示。文件夹恢复后自动消失。
- 没有权限读取的文件夹，或在没有连接的磁盘上的文件夹，不会被说成已不存在，提示会说明是哪一种。文件夹没有读取权限时，对话仍可继续，只是用不了其中的文件，与此前一样。
- 组织的工位里，这一行没有按钮，因为它的文件夹由组织架构决定。
- 「新对话」里如果有还没写文字、只附了文件的草稿，从其他对话带内容过来时，它会单独存为一份草稿。
- 对话的文件夹不能更换，所以下一步是新建对话。原来的对话仍可阅读。
- 文件夹本身不能使用时，`POST /api/sessions/:id/files/stat` 返回 `workspaceTrouble`（`missing`、`locked` 或 `unplugged`）。向文件夹无法访问的对话发送消息，仍以原来的错误码拒绝（`session_unrecoverable`，从未运行过的对话为 `workspace_missing`），新增的 `details.workspaceTrouble` 说明原因。文件相关的接口除 `workspace_missing` 外，还会返回 404 `workspace_locked` 或 `workspace_unplugged`。
- 「文件浏览」面板说明同样的情况，无法读取的文件夹也是如此，此前会显示内部错误。
