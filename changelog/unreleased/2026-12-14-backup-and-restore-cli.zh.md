# 备份与迁移：把整个安装备份成一个文件，在另一台电脑上恢复

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `backup`, `core`, `server`, `docs`
- **PR:** [#2214](https://github.com/Prism-Shadow/penguin-harness/pull/2214)
- **Issue:** [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[English](2026-12-14-backup-and-restore-cli.md)

「备份与迁移」（PRFC-0049）的第一部分：备份文件格式、`penguin backup` 与 `penguin backup restore`，都在预装的 `backup` 插件中。设置页、桌面端恢复与定时备份随后跟上。

- **`penguin backup`** 把整个数据根打成一个 `.tar.gz`：全部 Project、Agent、对话与 Trace、临时工作区、账号与设置、模型配置、已装插件与应用数据。它直接读文件，服务端运行时同样可用：每个文件按读取那一刻的内容打包，`web.db` 是一份一致的副本。依赖目录、Agent 的工具环境、缓存与日志（除非 `--include-logs`）不打包。数据根之外的 Workspace 列出大小，只有用 `--include-workspace` 指明才打包。写入前先检查磁盘空间。
- **密钥**——模型 API key、Agent 的 vault、消息机器人凭据、登录刷新令牌、SSH 密码、插件声明为 secret 的设置——从副本中取出。加 `--secrets` 时以口令加密随包（scrypt 与 AES-256-GCM）；不加则不带，命令会说明排除了几项。
- **`penguin backup verify <文件>`** 核对摘要与每个文件的校验和。
- **`penguin backup restore <文件>`** 在数据根上没有服务端运行时，以备份替换数据根。原数据根保留在旁边，名为 `<数据根>.before-restore-<时间>`。数据记录的每条路径都改写到本机，Windows、macOS、Linux 之间与不同用户名下都一样；数据根之外的 Workspace 建议放到本机主目录下的同一位置，可用 `--map` 改动。更新版本生成的备份会被拒绝。中途中断的恢复再次运行时从中断处继续。结束时给出恢复报告（也保存为 `restore-report.json`）：恢复了什么、需重新填写的密钥、需重新配置的机器、未找到的 Workspace。所有登录会话被清除，定时任务与消息机器人在下次启动时保持停止，直到被启用。该命令由 CLI 编译内置，不需要服务端，也不经插件加载器。
- **数据根的迁移记录。** 数据根可以记录自己的位置发生了迁移（`relocations.json`：从哪里到哪里、在哪两种系统之间）。Trace 从不改写；续接或分叉的对话、对话列表对 Trace 的索引、组织消息引用的文件，以及对话历史中助手的文字，都按记录在新位置找到迁移前记下的路径。
- **启动暂停。** 可以在 `web.db` 中让服务端下次启动时不启动定时调度或消息机器人；被暂停的部分解除后立即启动，无需重启。公司的日历事件随定时任务一起暂停。
- `penguin auth login`、`penguin backup --secrets` 与恢复时的口令询问在输入未给出一行就结束时立即报错，不再像成功一样退出。
