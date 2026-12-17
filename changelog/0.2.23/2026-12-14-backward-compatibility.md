# Backward compatibility

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`, `core`, `server`, `library/project`
- **PR:** [#2207](https://github.com/Prism-Shadow/penguin-harness/pull/2207), [#2202](https://github.com/Prism-Shadow/penguin-harness/pull/2202), [#2205](https://github.com/Prism-Shadow/penguin-harness/pull/2205), [#2187](https://github.com/Prism-Shadow/penguin-harness/pull/2187)
- **Issue:** [#2199](https://github.com/Prism-Shadow/penguin-harness/issues/2199), [#2192](https://github.com/Prism-Shadow/penguin-harness/issues/2192), [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[中文版](2026-12-14-backward-compatibility.zh.md)

## Machines on servers without the per-Session usage read

The chat header reads a conversation's cost from `usage/sessions/:sessionId` ([opening a conversation](2026-12-14-conversation-open-usage.md)), asked of the server that runs the Session. A connected machine whose server predates that route answers it 404. The Web App then takes the row out of the Agent's per-Session usage list, as it did before, so the header still shows the machine's cost. A 404 from this server itself is not retried that way.

Nothing to do. Updating the machine's server removes the extra request.

#### Lifetime

Kept until 1.0. Whoever prepares 1.0 removes the 404 branch and the `getUsage` call after it in `library/session/src/web/chat/session/session-usage-read.ts`, and the "predates the Session's own read" case in `library/session/src/web/test/session-usage-read.test.ts`.

The product owner chose the next two sections on 2026-12-14 ([#2192](https://github.com/Prism-Shadow/penguin-harness/issues/2192)).

## Builds from before `projects/` on a data root whose Projects this build created

[Projects get a link at their old place](2026-12-14-fix-layout-conflict-default-project.md). The old shape still supported is a build from 0.2.18 or earlier, which opens a Project at `<root>/<id>`. It now reaches the Project's folder under `projects/` through the link, the same way it already reached a Project the [2026-11-20 migration](../0.2.19/2026-11-20-backward-compatibility.md) moved.

### Scope

- A Project created from this build on, and the `default_project` seeded on a fresh data root.
- At every start, each Project under `projects/` that has no link yet, which includes those created by 0.2.19 to 0.2.22.
- A link is made only when nothing is at that name and the id contains an underscore. Other Projects are covered by the next section.

### What you need to do

Nothing.

### Lifetime

Until 1.0. The owner of core's `state/layout-migration/` removes it together with the layout migration. The migration's cleanup step deletes these links along with the ones it left itself.

## Data roots that already hold two folders for one Project

The old shape still supported is a data root holding both `<root>/<id>` and `<root>/projects/<id>`. Until now this made the server refuse to start. Each start now checks for it before anything moves:

- If the top-level folder is untouched, it is moved to `<root>/.layout-conflicts/<id>-<UTC time>/`. This also applies when both folders are untouched.
- Otherwise, if the folder under `projects/` is untouched, that one is moved there, and the top-level folder moves into `projects/` the way the migration moves any old Project.
- If both hold work, the start stops and nothing moves.

A folder is untouched when it holds only the built-in Agents, and no conversation, Workspace, draft, non-empty memory file or organization. The `.project_config.toml` isn't compared: a renamed config or a saved key stays in the folder that was moved aside.

### Scope

Every data root a server of this build starts on. Nothing is deleted.

### What you need to do

Nothing, unless both folders hold work. The start message then says what each folder holds. Quit PenguinHarness, move the folder you don't want to keep into `<root>/.layout-conflicts/`, and start again. To get back anything from a folder that was moved aside, copy it back by hand.

### Lifetime

Until 1.0. The owner of core's `state/layout-migration/` removes the handling together with the layout migration. The folders in `.layout-conflicts/` are the user's data, and no build removes them.

The product owner chose the section below on 2026-12-14 ([#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)).

## Penguin Go connections without a stored off-peak schedule

Connecting Penguin Go and **Sync models** now store the off-peak schedule the platform sends with its DeepSeek models ([Penguin Go off-peak pricing](2026-12-14-penguin-go-off-peak-sync.md)). A Project connected earlier stores the platform's list price and no schedule, so its off-peak DeepSeek usage would be priced at the peak rate until its next sync. Once per Project, as the App starts, a Project whose Penguin Go group holds a key gets the built-in DeepSeek schedule, which is the one the platform sends, for each `penguin-go` row whose built-in row declares one and that has none stored. A schedule already stored and every other row are left alone. The server's `project_data_migrations` ledger records the Project as done (`2026-12-14-penguin-go-off-peak`), so schedules cleared afterwards, for example by **Restore defaults**, stay cleared until the next sync. A Project created by this release is recorded done at creation. Usage already recorded is priced at read time, so past off-peak usage on those rows now shows at half, which is what Penguin Go charged.

Nothing to do.

#### Lifetime

Kept until 1.0. Whoever prepares 1.0 (the observability and model-pricing owner) removes `library/project/src/penguin-go-off-peak-migration.ts` and its subpath export, its call in `ProjectConfigService.migrateStoredConfigs`, the `PENGUIN_GO_OFF_PEAK_MIGRATION` line in the server's `ProjectServiceProvider`, and `library/project/test/penguin-go-off-peak-migration.test.ts`.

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
