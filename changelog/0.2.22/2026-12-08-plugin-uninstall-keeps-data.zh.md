# 卸载插件保留其工作台数据

- **Date:** 2026-12-08
- **Type:** fix
- **Scope:** `server`, `web`, `cli`
- **PR:** [#2084](https://github.com/Prism-Shadow/penguin-harness/pull/2084)

[English](2026-12-08-plugin-uninstall-keeps-data.md)

从 Agent 或从整个服务端卸载插件，不再删除其工作台保存的数据，例如已完成的训练记录与数据集。插件的 Skill、钩子包、MCP Server 与工作台仍会删除，工作台的历史版本一并删除。每个数据文件夹（Agent 目录下的 `app/data/<workbench>`）原地保留，重新安装该插件即可找回。

卸载确认写明将删除什么、保留什么：每个数据文件夹的路径、文件数与大小，从服务端卸载时则是各 Agent 的合计。未勾选的**同时删除其数据**用于一并删除数据。`penguin agent plugin rm` 打印保留的每个文件夹，并支持 `--delete-data`。API 在 `DELETE …/agents/:agentId/plugins/:name` 与 `DELETE /api/admin/plugins` 上接受 `deleteData=1`，`GET …/agents/:agentId/plugins/:name/data` 统计这些文件夹。在仍运行旧版本的机器上，卸载照旧删除数据，确认中也会如此说明。
