# WSL 沙盒按名称拒绝不可达的 Windows 宿主 MCP 脚本并映射沙盒内路径

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `sandbox-wsl`
- **PR:** [#2009](https://github.com/Prism-Shadow/penguin-harness/pull/2009)

[English](2026-12-01-sandbox-wsl-windows-host-paths.md)

在 Windows 启用 WSL 沙盒时，以 `node <宿主路径>`（如 `C:\Users\…\.penguin\data\plugins\node_modules\…/mcp/launch.mjs`）启动的插件 `stdio` MCP Server 会绕过此前仅检查 `argv[0] === hostRuntime` 的守卫，将原始 Windows 路径直接传给 WSL 内的 Linux `node`，导致报错 `Cannot find module '/mnt/c/…/workspaces/…/C:\Users\…'`。

## 细节

- `launchJob` / `mapGuestCommand` 现会检查整个 `argv` 中的 Windows 宿主路径（包括 `--flag=C:\…` 形式的参数）。
- 位于沙盒挂载目录之外的 Windows 宿主路径（例如 `.penguin/data/plugins/` 下的插件 MCP Server 或禁用了 interop 无法运行的宿主可执行文件）会在启动前按名称明确拒绝，提示需要在完全访问会话中运行。
- 位于沙盒挂载目录内的 Windows 路径参数（例如工作区内的脚本）会自动转换为 `/mnt/<盘符>/…` 形式，便于发行版内的 Linux 运行时正确解析。
