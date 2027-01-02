# Remove mutual web dependencies between plugin and agent

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/plugin`, `library/agent`, `packages/server`, `packages/web`
- **PR:** [#2643](https://github.com/Prism-Shadow/penguin-harness/pull/2643)

[中文版](2027-01-02-plugin-agent-web-zero-dep.zh.md)

The plugin and agent web halves no longer import each other directly. `AgentCreateRequest` moved from `library/plugin/src/types.ts` to `library/agent/src/types.ts` (dropping the duplicate `AgentAuthor` definition), `IconRef` imports point to `@prismshadow/penguin-library-http/types`, cross-domain wire DTO types are read from `@prismshadow/penguin-server/api` with zero new slots or `ifaces.json` changes, and the cross-domain `plugin-repair` and `system-agent` tests moved to `packages/web/test/`.
