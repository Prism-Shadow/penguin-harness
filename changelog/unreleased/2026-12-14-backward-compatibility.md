# Data compatibility

- **Date:** 2026-12-14
- **Type:** feat
- **Scope:** `server`, `core`
- **PR:** [#2187](https://github.com/Prism-Shadow/penguin-harness/pull/2187)

[中文版](2026-12-14-backward-compatibility.zh.md)

## Thinking levels that were left unset

Every stored thinking setting now holds an explicit level (see [per-model thinking levels](2026-12-13-per-model-thinking-levels.md)). Before this release a setting could be left unset, and the request then fell through to a built-in `medium`. Once per Project, as the App starts, each unset level is written out as the level it already ran at:

- An Agent (an employee included) without `model.thinking_level` gets the Project's new-chat level where one is stored, else `medium`.
- A conversation, and an Agent's API settings, without a level gets its Agent's level as it applies on the model it runs on.
- A Project without a new-chat thinking level gets `medium`.

Where the model does not list the level, the level it runs as on that model is written instead, for example `high` on DeepSeek V4 Pro. Where no model can be resolved, the level is written as it is. A level already stored is never changed. The server's `project_data_migrations` ledger records the Project as done (`2026-12-14-thinking-levels`), so the migration never runs on it again, and a level you change afterwards stays as you set it. A failed write is retried at the next start. A Project created by this release is recorded done at creation.

What you see and what is sent stay the same. The pickers now show the level that was in effect all along.

Nothing to do.

#### Lifetime

Kept until 1.0. Whoever prepares 1.0 removes `packages/server/src/services/thinking-level-migration.ts`, its call in the server's `Startup` (`platform.ts`), the `THINKING_LEVEL_MIGRATION` line in `ProjectServiceProvider`, and `packages/server/test/thinking-level-migration.test.ts`.
