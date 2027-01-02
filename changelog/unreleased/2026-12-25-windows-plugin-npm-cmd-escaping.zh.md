# Windows 插件安装不再因 `cmd.exe` 损坏或注入 `npm` 参数

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `plugin`

[English](2026-12-25-windows-plugin-npm-cmd-escaping.md)

Windows 插件安装调用 `PATH` 中的 `npm` 时，优先直接运行同目录的 `node.exe` 和 `npm-cli.js`。回退到 `.cmd` 时，会开启 `windowsVerbatimArguments` 并转义参数。

## 细节

- `library/plugin/src/install.ts` 新增 `resolveWindowsPathNpm`。标准 Node.js 或 `.exe`/`.com` 环境不再经过 `cmd.exe`。
- `install.ts` 新增 `escapeWinCmdArg` 与 `buildNpmSpawn`。`process-tree.ts` 新增 `windowsVerbatimArguments` 选项。版本范围 (`^`、`>=`、`||`) 与 `&` 参数不再被 `cmd.exe` 破坏。
- `library/plugin/test/win32-npm-command.test.ts` 新增单元测试。
