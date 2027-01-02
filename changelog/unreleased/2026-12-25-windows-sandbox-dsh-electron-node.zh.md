# `sandbox-dsh` 通过 `process.execPath` 启动子进程时设置 `ELECTRON_RUN_AS_NODE=1`

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `sandbox-dsh`

[English](2026-12-25-windows-sandbox-dsh-electron-node.md)

DSH 沙箱通过 `process.execPath` 包装命令时，适配器现已返回 `ELECTRON_RUN_AS_NODE=1`。Windows 桌面端不再误启动图形界面 Electron 实例。

## 细节

- `plugins/sandbox-dsh/src/index.ts` 新增 `dshRunnerEnv`。`confined.argv[0]` 等于 `process.execPath` 会附加 `ELECTRON_RUN_AS_NODE=1`。
- 在 `windows-shells.test.ts` 中新增单元测试。
