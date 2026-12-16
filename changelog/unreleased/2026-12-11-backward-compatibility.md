# Data compatibility

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `library/project`, `server`
- **PR:** [#2132](https://github.com/Prism-Shadow/penguin-harness/pull/2132), [#2161](https://github.com/Prism-Shadow/penguin-harness/pull/2161)
- **Issue:** [#2122](https://github.com/Prism-Shadow/penguin-harness/issues/2122)

[中文版](2026-12-11-backward-compatibility.zh.md)

## Model rows without the model's own output limit

Model rows gained `max_output_tokens`, the model's own output limit, which caps every request (see [the 128000 output ceiling](2026-12-10-max-output-128k.md)). A Project created before this release stores its built-in rows without it. Once per Project, as the App starts, each row that matches a built-in catalog row, lacks the field, and whose catalog row states a limit gets the catalog's value. A value already on a row and every row the catalog does not list (models you added) are left alone. The server's `project_data_migrations` ledger records the Project as done (`2026-12-11-max-output-tokens`), so the migration never runs on it again, and a value you remove afterwards stays removed. A failed write is retried at the next start. A Project created by this release is recorded done at creation. A file read only by the CLI or the SDK is migrated the next time a server starts on its data root.

Nothing to do.

#### Lifetime

Kept until 1.0. Whoever prepares 1.0 removes `library/project/src/max-output-tokens-migration.ts`, its call and the `dataMigrations` field in `ProjectConfigService.migrateStoredConfigs`, the `MAX_OUTPUT_TOKENS_MIGRATION` line in the server's `ProjectServiceProvider`, and `library/project/test/max-output-tokens-migration.test.ts`.

## Image-input flags still at the previous catalog's seed

[Reference images for image and video generation](2026-12-11-image-generation-references.md) marks five image models as taking images: OpenAI's GPT Image 2.5 Flare and OpenRouter's Nano Banana 3, Nano Banana 2.1, Seedream 5.0 Flash and Seedream 5.5. A Project created before this release may still store the `vision = false` the previous catalog seeded on their built-in rows, and as they are they refuse every reference image. Once per Project, as the App starts, each such row loses the flag (the current catalog seeds a model that takes images with none); every other field of the row is kept. A row that stores `vision = true` or no flag, a custom row and every other built-in row are left alone. The server's `project_data_migrations` ledger records the Project as done (`2026-12-11-image-input-flags`), after the seeded-price migration of [#2105](https://github.com/Prism-Shadow/penguin-harness/pull/2105) and before the output-limit migration above, each handed what the one before it wrote; it never runs on the Project again, so image input turned off afterwards stays off. A file that does not parse, or a write that fails, is retried at the next start. A Project created by this release is recorded done at creation. A file read only by the CLI or the SDK is migrated the next time a server starts on its data root.

Nothing to do. A `vision = false` set on one of these rows on purpose is set again after the migration, and it stays.

#### Lifetime

Kept until 1.0. Whoever prepares 1.0 removes `library/project/src/image-input-migration.ts` and its tests (`library/project/test/image-input-migration.test.ts`, `packages/server/test/image-input-migration.test.ts`), its entry in `ProjectConfigService.migrateStoredConfigs`, and the `IMAGE_INPUT_MIGRATION` line in the server's `ProjectServiceProvider`.

## Leftovers of interrupted installs by older installers

The installer ([installer resume](2026-12-11-installer-resume.md)) cleans up after a run that was killed part way. Two of the things it finds were written by installers older than this release:

- **Working directories in `TMPDIR` or `/tmp`.** Installers up to 0.2.22 unpacked into `mktemp -d` (`tmp.*`), and a machine install carries the release package into `penguin-release.*` there. A killed run leaves them behind, and on a tmpfs `/tmp` they hold memory until the next reboot. One is removed only when it belongs to the user running the installer, contains nothing but files those runs write, and nothing in it has changed for an hour (an older installer takes no lock to ask). `install.ps1` does the same for `%TEMP%\penguin-install-<pid>` whose process is gone.
- **A swap backup without a journal.** An older installer killed during its swap leaves `.old.<pid>/` without `.swap-journal`. The new installer then restores only the program directories that are missing and never replaces one that is there, since it cannot tell which ones were already swapped.

Nothing to do: running the installer again handles both.

#### Lifetime

Kept until 1.0. Whoever prepares 1.0 removes the `TMPDIR` / `/tmp` sweep (`is_stale_legacy_work_dir` and its loop in `sweep_stale_work` in `install.sh`; the `%TEMP%` part of `Remove-StaleInstallWork` in `install.ps1`), the journal-less branch of `recover_interrupted_swaps` / `Restore-InterruptedSwaps`, and their cases in `scripts/test-installer.sh`.
