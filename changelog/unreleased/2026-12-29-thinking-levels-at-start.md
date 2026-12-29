# The start of the server writes out missing thinking levels again

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `server`

[中文版](2026-12-29-thinking-levels-at-start.zh.md)

When the startup steps moved into the modules that own them, the one-time migration that writes out thinking levels a Project left unset was no longer called. No release has this gap. The migration now runs again while the server starts, after the migrations of the stored configs and before any conversation is opened, and a test starts a server on a Project that was never migrated. It also comes before the migration to the Self-Evolution Workbench, which makes a missing `default_agent` anew: the Agent and the conversations it had get the level they ran at, `medium`, and not the default model's own.
