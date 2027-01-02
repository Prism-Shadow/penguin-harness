# 备份与迁移：按部分备份与恢复

- **Date:** 2026-12-15
- **Type:** feature
- **Scope:** `plugins`, `server`, `web`, `cli`, `docs`
- **PR:** [#2253](https://github.com/Prism-Shadow/penguin-harness/pull/2253)
- **Issue:** [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[English](2026-12-15-backup-parts.md)

新增预装的 `backup` 插件：设置 › 服务器 › 备份与迁移，以及 `penguin backup`，可按部分备份一台服务器——每个 Project 的模型与设置、插件列表、Agent、对话记录——也可把四部分放进一个文件，并在本机或另一台电脑上逐部分恢复。

## 细节

- 页面有五行：全部、Project、插件列表、Agent、对话记录，每行有「备份」（直接下载）与「恢复…」（选择文件后打开对话框）。对话框先读完整个文件，拒绝不是备份、已损坏或不完整、由更新的格式制作、或不含该部分的文件；随后显示备份由谁、何时制作，每部分一行数量，被跳过的项按名称附原因，并且只在本机已有内容时提供选择：保留本机的（默认）或用备份替换。进度旁有「停止」按钮。结束后该行显示恢复与跳过了什么、还需要做什么，并附「已归档对话」的链接；新增或替换了 Project 或 Agent 时另附「刷新」链接，刷新后它们出现在应用的列表中。
- `penguin backup projects|plugins|agent-state|traces|all [--out]` 下载备份，并打印各项数量与未包含的 Agent。`penguin backup restore <部分>|all <文件>` 打印同样的计划，只有加 `--yes` 才恢复，默认保留本机已有的内容，除非加 `--replace`。
- 备份文件是 gzip 压缩的 tar，不含任何秘密：API key、`[plugins]` 表与 Vault 的值都不带，账号、登录、消息机器人、Workspace 文件夹与用量也不带。超出 Agent 包上限的 Agent 不会被包含，并会被列出。
- 恢复时，缺少的 Project 经宿主自己的 Project 创建流程创建，插件从插件源安装到使用它的 Project。替换 Project 会保留本机已填的 API key 与它的插件表；替换 Agent 会保留它的对话与 Vault，并先保存一个快照。恢复的定时任务处于关闭状态，恢复的对话放在「已归档对话」中，再次恢复不会重复添加。
- 路由为 `GET /api/admin/backup/:part` 与 `POST /api/admin/backup/restore/{plan,projects,agent-state,traces}`，需要管理员且需要本人登录：本地 API 令牌得到 `human_required`。
- 插件 face 导出 `Snapshots` 与 `Traces` 类型，插件因此可以经快照导入替换 Agent 的 State，经 Trace 导入导入对话。
