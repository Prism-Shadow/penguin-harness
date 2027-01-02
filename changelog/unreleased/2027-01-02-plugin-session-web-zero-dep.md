# Remove mutual web dependencies between plugin and session

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/plugin`, `library/session`, `packages/web`
- **PR:** [#2644](https://github.com/Prism-Shadow/penguin-harness/pull/2644)

[中文版](2027-01-02-plugin-session-web-zero-dep.zh.md)

The plugin and session libraries no longer depend on each other directly. `TaskCreateRequest` and `TaskInputPart` moved from `library/plugin/src/types.ts` into `library/session/src/contract.ts`, `library/session/src/web/` reads `IconRef` from `@prismshadow/penguin-library-http/types` and HTTP wire DTOs from `@prismshadow/penguin-server/api`, and the cross-library draft-cache tests moved to `packages/web/test/`.
