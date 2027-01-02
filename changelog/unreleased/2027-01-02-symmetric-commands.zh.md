# 跨浏览器与服务端运行时的对称命令机制

- **Date:** 2027-01-02
- **Type:** feature
- **Scope:** `core`, `web-plugin`, `web`, `server`, `setting`
- **PR:** [#2647](https://github.com/Prism-Shadow/penguin-harness/pull/2647)

[English](2027-01-02-symmetric-commands.md)

新增跨运行时对称的命令注册表（`@prismshadow/penguin-core/commands`），并在浏览器与服务端模块树中对称挂载 `CommandsModule` 槽位，支持结构化入参、结构化结果、作用域后进先出处理器及远端命令联邦调度。

## 细节

- 在 `@prismshadow/penguin-core/commands` 新增零 Node/React 依赖的 `CommandRegistry`、`CommandDescriptor`、`CommandOutcome`、`CommandError` 与 `RemoteCommandProvider`。
- 通过 `@prismshadow/penguin-web-plugin` 暴露 `executeCommand`、`registerCommand`、`canExecuteCommand`、`listCommands` 以及 `CommandsModule.commands` 槽位类型。
- 在 `packages/web`（`WebRoot`）挂载 `CommandsModule`，并将全局快捷键调度（`onCommand` / `runCommand`）与 `AppPalette` 的 `/api/command` 远端通告联邦接入同一浏览器命令注册表。
- 在 `packages/server`（`WebShellModule`）对称挂载 `CommandsModule`，并将服务端贡献命令接入 `/api/command`（`library/setting`），与桌面宿主命令通告共存。
