# 向后兼容：不认识后台对话的机器

- **Date:** 2026-12-27
- **Type:** feat
- **Scope:** `web`, `library/session`
- **PR:** [#0000](https://github.com/Prism-Shadow/penguin-harness/pull/0000)

[English](2026-12-22-session-states-backward-compatibility.md)

版本早于本次改动的已连接机器只有两个对话列表，而不是三个。

- **它的 Session。** 不带 `category`，人归档的对话与由程序打开的对话都是 `archived: true`。Web App（`packages/web/src/lib/session-grouping.ts` 的 `sessionCategory`）照旧把它们读作已归档或活跃。
- **它的列表。** 它忽略 `list=background`，返回的是自己的归档。服务端（`library/session/src/archived-sessions-service.ts`）不把这份结果放进**后台对话**，所以这台机器的后台对话仍列在**已归档对话**中。
- **它的运行。** 机器按自己的规则行事：升级之前，在那里归档的对话仍可能运行。

用户只需升级那台机器。两处代码都标有 `compat(1.0)`，由 `packages/web` 与 `library/session` 的维护者在 1.0 移除。
