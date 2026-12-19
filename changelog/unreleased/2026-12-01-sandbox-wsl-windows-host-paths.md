# WSL sandbox refuses unreachable Windows host MCP scripts by name and maps in-sandbox paths

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `sandbox-wsl`
- **PR:** [#2009](https://github.com/Prism-Shadow/penguin-harness/pull/2009)

[中文版](2026-12-01-sandbox-wsl-windows-host-paths.zh.md)

On Windows with the WSL sandbox active, a plugin `stdio` MCP server configured as `node <host-path>` (such as `C:\Users\…\.penguin\data\plugins\node_modules\…/mcp/launch.mjs`) bypassed the previous `argv[0] === hostRuntime` check and passed the raw Windows path into Linux `node` inside WSL, failing with `Cannot find module '/mnt/c/…/workspaces/…/C:\Users\…'`.

## Details

- `launchJob` / `mapGuestCommand` now checks Windows host paths across `argv` (including `--flag=C:\…` values).
- Windows paths outside the sandbox's mounted roots (such as plugin MCP servers under `.penguin/data/plugins/` or host binaries with interop disabled) are refused up front with a clear message naming the path and explaining that local host MCP servers require a full-access Session on this backend.
- Windows path arguments that lie inside the sandbox's mounted roots (such as scripts inside the Workspace) are translated to their `/mnt/<drive>/…` Linux spelling so Linux runtimes in the distro can resolve them.
