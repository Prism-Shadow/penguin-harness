# 备份与迁移：恢复之后的服务端

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `backup`, `server`, `docs`
- **PR:** [#2217](https://github.com/Prism-Shadow/penguin-harness/pull/2217)
- **Issue:** [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[English](2026-12-14-backup-restore-runtime.md)

「备份与迁移」（PRFC-0049）的第二部分：服务端如何对待从备份恢复的数据根，由预装的 `backup` 插件的服务端模块承担。使用它的设置页随后跟上。

- **设置 › 备份与迁移所用的接口**（`/api/admin/backup/restore`）：上次恢复的报告、服务器启动时仍暂停的部分、被挪开保留的数据根（`<数据根>.before-restore-<时间>`）及其大小；启用定时任务与消息机器人（立即启动，无需重启）、关闭报告、删除一个被挪开的数据根。仅管理员；所有改动都需要本人登录，本地 API 令牌不行。没有任何 Project 运行 backup 模块的服务器对这些接口返回 `404`。
- **插件重新安装**：恢复到不同系统或架构后，backup 模块首次启动时通过服务器自己的插件安装器重新安装插件——registry 的插件按名称与版本，上传的插件用 `plugins/archives/` 中保存的包——随后服务器加载新装的副本。失败的保持原样并在报告中列出。
- 插件接口（`@prismshadow/penguin-server/plugin`）另以类型导出插件安装器（`PluginPackages`）与 App 的重新组装（`Reassembly`），服务器也把插件安装器提供给插件模块。
