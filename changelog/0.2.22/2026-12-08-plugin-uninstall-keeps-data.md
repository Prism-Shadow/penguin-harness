# Uninstalling a plugin keeps its workbenches' data

- **Date:** 2026-12-08
- **Type:** fix
- **Scope:** `server`, `web`, `cli`
- **PR:** [#2084](https://github.com/Prism-Shadow/penguin-harness/pull/2084)

[中文版](2026-12-08-plugin-uninstall-keeps-data.zh.md)

Uninstalling a plugin from an agent, or from the whole server, no longer deletes the data its workbenches keep, such as finished training runs and datasets. The plugin's Skills, hook package, MCP servers and workbenches still go, with the workbenches' history. Each data folder (`app/data/<workbench>` in the agent's folder) stays where it was, and installing the plugin again finds it.

The uninstall confirmation names what it removes and what stays: each data folder with its path, file count and size, or for a server-wide uninstall the total across the agents. An unticked **Also delete its data** box deletes the data too. `penguin agent plugin rm` prints each folder it kept and takes `--delete-data`. The API takes `deleteData=1` on `DELETE …/agents/:agentId/plugins/:name` and `DELETE /api/admin/plugins`, and `GET …/agents/:agentId/plugins/:name/data` measures the folders. On a machine still running an older version, the uninstall deletes the data as before, and the confirmation says so.
