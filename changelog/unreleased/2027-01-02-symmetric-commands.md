# Symmetric command registry across browser and server runtimes

- **Date:** 2027-01-02
- **Type:** feature
- **Scope:** `core`, `web-plugin`, `web`, `server`, `setting`
- **PR:** [#2647](https://github.com/Prism-Shadow/penguin-harness/pull/2647)

[中文版](2027-01-02-symmetric-commands.zh.md)

Added a runtime-symmetric command registry (`@prismshadow/penguin-core/commands`) and mounted matching `CommandsModule` slots in both the browser and server module trees, backed by structured inputs, structured outcomes, scoped LIFO handlers, and remote command federation.

## Details

- Added `@prismshadow/penguin-core/commands` with `CommandRegistry`, `CommandDescriptor`, `CommandOutcome`, `CommandError`, and `RemoteCommandProvider` (zero Node or React dependencies).
- Exposed `executeCommand`, `registerCommand`, `canExecuteCommand`, `listCommands`, and `CommandsModule.commands` slot types through `@prismshadow/penguin-web-plugin`.
- Mounted `CommandsModule` in `packages/web` (`WebRoot`) and backed global shortcut dispatch (`onCommand` / `runCommand`) and `AppPalette` remote `/api/command` federation on the shared browser `CommandRegistry`.
- Mounted symmetric `CommandsModule` in `packages/server` (`WebShellModule`) and wired server-contributed commands into `/api/command` (`library/setting`) alongside desktop host command offers.
