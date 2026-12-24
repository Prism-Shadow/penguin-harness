# The app can only take less from the old component library

- **Date:** 2026-12-25
- **Type:** process
- **Scope:** `ui-rules`, `scripts`

[中文版](2026-12-25-old-library-limit.zh.md)

`node scripts/check-ui-rules.mjs` now counts what the app still imports from `@prismshadow/penguin-ui`, name by name, and fails when a name is taken more often than before. The message says what to write instead where there is something.

## Details

- `library/ui-rules/old-library-limits.json` holds the counts, 551 in all. `--update-baseline` lowers them; nothing raises them.
- A count holds for the whole app, not for one file, so a screen can still be split or moved.
- Tests, build scripts, the public sites and the pages of workbenches are not counted: a workbench's page can't use the new library yet.
