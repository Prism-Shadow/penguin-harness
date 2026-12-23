# `penguin org` is the company plugin's CLI module

- **Date:** 2026-12-23
- **Type:** refactor
- **Scope:** `cli`, `server`, `plugins`
- **PR:** [#0000](https://github.com/Prism-Shadow/penguin-harness/pull/0000)
- **Breaking:** yes — `@prismshadow/penguin-server/cli` no longer exports the organization commands, their messages and their types

[中文版](2026-12-23-org-command-in-company-plugin.zh.md)

`penguin org` moved from the server package into `@penguinharness/agent-company`, the plugin whose Skills use it. Its words, options, help, output and requests are what they were, in both languages. Like `penguin browser`, it is compiled into every CLI, also the one a hot push carries, so it is there whatever plugins an Agent or a server has.

## Details

- `plugins/agent-company` carries the command, its messages and its interface table as the `./cli` export. The organization routes, the scheduler and the files stay in the server.
- The terminal palette (`dim`, `supportsColor`) moved to `@prismshadow/penguin-library-cli/terminal-color`. `@prismshadow/penguin-server/cli` still exports it.
- The builtin plugin prefix leaves out a package whose only code is a CLI module.

## Compatibility

Removed from `@prismshadow/penguin-server/cli`: `registerOrgCommand`, `OrgCommand`, `bootCompanyCommands`, `CompanyCommands`, `CompanyCommandsModule`, the types `CompanyCommand` and `CompanyCommandsSlots`, the `org` group of `getMessages()`, and the organization types (`OrganizationDetail`, `OrgTicketItem` and the others). Import the types from `@prismshadow/penguin-server/api`. For the rest, run `penguin org` with `--json`, or call the organization routes under `/api/projects/<project_id>/organizations`.
