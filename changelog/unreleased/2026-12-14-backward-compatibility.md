# Backward compatibility

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`, `library/project`, `server`
- **PR:** [#2207](https://github.com/Prism-Shadow/penguin-harness/pull/2207), [#2205](https://github.com/Prism-Shadow/penguin-harness/pull/2205)
- **Issue:** [#2199](https://github.com/Prism-Shadow/penguin-harness/issues/2199), [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[中文版](2026-12-14-backward-compatibility.zh.md)

## Machines on servers without the per-Session usage read

The chat header reads a conversation's cost from `usage/sessions/:sessionId` ([opening a conversation](2026-12-14-conversation-open-usage.md)), asked of the server that runs the Session. A connected machine whose server predates that route answers it 404. The Web App then takes the row out of the Agent's per-Session usage list, as it did before, so the header still shows the machine's cost. A 404 from this server itself is not retried that way.

Nothing to do. Updating the machine's server removes the extra request.

#### Lifetime

Kept until 1.0. Whoever prepares 1.0 removes the 404 branch and the `getUsage` call after it in `library/session/src/web/chat/session/session-usage-read.ts`, and the "predates the Session's own read" case in `library/session/src/web/test/session-usage-read.test.ts`.

## Penguin Go connections without a stored off-peak schedule

Connecting Penguin Go and **Sync models** now store the off-peak schedule the platform sends with its DeepSeek models ([Penguin Go off-peak pricing](2026-12-14-penguin-go-off-peak-sync.md)). A Project connected earlier stores the platform's list price and no schedule, so its off-peak DeepSeek usage would be priced at the peak rate until its next sync. Once per Project, as the App starts, a Project whose Penguin Go group holds a key gets the built-in DeepSeek schedule, which is the one the platform sends, for each `penguin-go` row whose built-in row declares one and that has none stored. A schedule already stored and every other row are left alone. The server's `project_data_migrations` ledger records the Project as done (`2026-12-14-penguin-go-off-peak`), so schedules cleared afterwards, for example by **Restore defaults**, stay cleared until the next sync. A Project created by this release is recorded done at creation. Usage already recorded is priced at read time, so past off-peak usage on those rows now shows at half, which is what Penguin Go charged.

Nothing to do.

#### Lifetime

Kept until 1.0. Whoever prepares 1.0 (the observability and model-pricing owner) removes `library/project/src/penguin-go-off-peak-migration.ts` and its subpath export, its call in `ProjectConfigService.migrateStoredConfigs`, the `PENGUIN_GO_OFF_PEAK_MIGRATION` line in the server's `ProjectServiceProvider`, and `library/project/test/penguin-go-off-peak-migration.test.ts`.
