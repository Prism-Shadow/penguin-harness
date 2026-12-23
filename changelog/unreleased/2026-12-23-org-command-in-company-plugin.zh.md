# `penguin org` 成为公司插件的 CLI 模块

- **Date:** 2026-12-23
- **Type:** refactor
- **Scope:** `cli`, `server`, `plugins`
- **PR:** [#0000](https://github.com/Prism-Shadow/penguin-harness/pull/0000)
- **Breaking:** yes — `@prismshadow/penguin-server/cli` 不再导出组织命令及其文案与类型

[English](2026-12-23-org-command-in-company-plugin.md)

`penguin org` 从 server 包移到了 `@penguinharness/agent-company`，也就是其 Skill 使用这组命令的插件。命令词、选项、帮助、输出与发出的请求都与原来相同，中英文皆然。它与 `penguin browser` 一样编译进每一份 CLI，包括热推送的 CLI，因此无论 Agent 或服务端装了哪些插件，这组命令都在。

## 细节

- `plugins/agent-company` 以 `./cli` 导出携带命令、文案与接口表。组织的路由、调度器与文件仍在服务端。
- 终端配色（`dim`、`supportsColor`）移到 `@prismshadow/penguin-library-cli/terminal-color`，`@prismshadow/penguin-server/cli` 仍然导出它们。
- 只带 CLI 模块、没有其他代码的包不进内置插件前缀。

## 兼容性

以下内容从 `@prismshadow/penguin-server/cli` 移除：`registerOrgCommand`、`OrgCommand`、`bootCompanyCommands`、`CompanyCommands`、`CompanyCommandsModule`，类型 `CompanyCommand` 与 `CompanyCommandsSlots`，`getMessages()` 的 `org` 组，以及组织相关的类型（`OrganizationDetail`、`OrgTicketItem` 等）。类型请改从 `@prismshadow/penguin-server/api` 导入；其余用途请运行 `penguin org` 并加 `--json`，或调用 `/api/projects/<project_id>/organizations` 下的组织路由。
