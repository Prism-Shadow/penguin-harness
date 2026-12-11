# Backward compatibility: image-input flags still at the previous catalog's seed, migrated once

- **Date:** 2026-12-11
- **Type:** process
- **Scope:** `library/project`, `server`
- **PR:** [#2161](https://github.com/Prism-Shadow/penguin-harness/pull/2161)

[中文版](2026-12-11-backward-compatibility.zh.md)

This batch migrates one old shape, from [Reference images for image and video generation](2026-12-11-image-generation-references.md): the image-generation rows the previous catalog marked as taking no images lose that mark once.

## 1. Image-input flags still at the previous catalog's seed

### What old shape is migrated

A built-in row whose `.project_config.toml` entry still holds the `vision = false` the previous catalog seeded it with, for the five image models the catalog now marks as taking images: OpenAI's GPT Image 2.5 Flare and OpenRouter's Nano Banana 3, Nano Banana 2.1, Seedream 5.0 Flash and Seedream 5.5. As they are, they refuse every reference image. Each such row loses the flag (the current catalog seeds a model that takes images with none), once per Project as the App starts; every other field of the row is kept. A row that stores `vision = true` or no flag, a custom row and every other built-in row are not touched. The run is recorded in web.db's `project_data_migrations` ledger as `2026-12-11-image-input-flags`, after the seeded-price migration of [#2105](https://github.com/Prism-Shadow/penguin-harness/pull/2105), and never repeats, so a user who turns image input off afterwards keeps it off; a Project created by this version is recorded at its creation. A file that does not parse, or a write that fails, is tried again at the next start.

### Scope

The server's start (`ProjectConfigService.migrateStoredConfigs`, `image-input-migration.ts`) on every Project of the data root. A file read by the CLI or the SDK alone is not migrated until the server next starts.

### Do users need to do anything

No. A user who set `vision = false` on one of these rows on purpose sets it again after the migration, and it stays.

### When it can be removed

At 1.0, by whoever prepares it: `library/project/src/image-input-migration.ts` and its tests (`library/project/test/image-input-migration.test.ts`, `packages/server/test/image-input-migration.test.ts`), its entry in `ProjectConfigService.migrateStoredConfigs`, and the line recording it in the server's `ProjectServiceProvider`.
