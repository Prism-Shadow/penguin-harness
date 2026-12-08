# PenguinHarness

TypeScript monorepo (`Node >= 24`, `pnpm 11`):
- `packages/`: SDK (`core`), HTTP server (`server`), Web App (`web`), CLI (`cli`), Electron shell (`desktop`), shared UI (`ui`, `ui-gallery`), sites (`landing`, `docs`), protocol (`amsp`), `a2ui`, `theme-pack`, `skills`, `hmr`.
- `library/`: domain packages (`model`, `session`, `setting`, `project`, `agent`, etc.).
- `plugins/`: shipped user-facing plugin packages.

Verification (run narrowest first):
- `git diff --check`
- `pnpm lint` (oxlint)
- `pnpm check:invariants` (repo architectural and changelog/content guards)
- `pnpm format:check` (Prettier; skips `*.md`)
- `pnpm --filter <pkg> exec vitest run <file>`
- `pnpm --filter <pkg> typecheck`

Stay strictly inside the current checkout. Keep diffs minimal and verified.
