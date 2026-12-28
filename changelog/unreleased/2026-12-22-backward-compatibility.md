# Backward compatibility

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `server`, `library/project`
- **PR:** [#2413](https://github.com/Prism-Shadow/penguin-harness/pull/2413)

[中文版](2026-12-22-backward-compatibility.zh.md)

## API keys stored on single models

Earlier versions stored a key typed on a model on that model alone. [New keys go to the group](2026-12-22-provider-api-keys.md), and the keys already there move once. The product owner decided this on 2026-12-23.

### Scope

- Each Project whose `.project_config.toml` was written by an earlier version, once, at the server's first start on this version. The ledger `project_data_migrations` in `web.db` records it as `2026-12-23-provider-keys`. New Projects are recorded as done when they are created.
- When every keyed model of a group holds the same key and the group has none, the key moves to `[providers.<id>]` and leaves the models. Models of that group without a key can use it from then on.
- When the models of a group hold different keys, nothing moves: each keeps its own.
- A group that already has a key, a model whose base URL is on another host, and every model of **Custom** keep what they have.
- A group also stays as it is when a model without a key uses a different key from the server's environment, works without one (such as an open vLLM server), or sends its requests to another host than the models with one.
- Files from before 0.2.15, which have no `[providers]` table, follow the same rules. Loading such a file still moves the base URL and the protocol that all models of a group share, but no longer their key: that waits for the server's start.
- Comments, unknown fields and the order of the file stay. The write is atomic; a start that is cut short finishes the move next time, and a second run changes nothing. A change saved to the file while the server starts is kept. A file that cannot be edited this way is left as it is.

### What you need to do

Nothing. To give a model its own key again, type it in the model's settings and choose **This model only**.

A key stored with `penguin config model add --api-key-scope model` before the server's first start on this version is moved to the group at that start, if the rules above allow it. Store it again afterwards to keep it on the model.

### Going back to an earlier version

0.2.15 and later read a group's key and run every model as before. Versions older than 0.2.15 do not know `[providers]`: the models show no key, and it must be typed again.

### Lifetime

Kept until 1.0. Whoever prepares 1.0 removes `library/project/src/provider-key-migration.ts` with its subpath export and its test, its entry in `ProjectConfigService.migrateStoredConfigs`, and the `PROVIDER_KEYS_MIGRATION` line in the server's `services/project-service.ts`. `library/project/src/provider-keys.ts` stays: **Restore defaults** uses it.
