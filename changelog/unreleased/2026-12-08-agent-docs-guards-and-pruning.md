# Replaced unstructured agent skill prose with mechanical guards and a minimal root AGENTS.md

- **Date:** 2026-12-08
- **Type:** refactor
- **Scope:** `web`, `scripts`, `ci`, `docs`
- **PR:** [#2070](https://github.com/Prism-Shadow/penguin-harness/pull/2070)

[中文版](2026-12-08-agent-docs-guards-and-pruning.zh.md)

Added mechanical lint, script, and TypeScript AST guards for repository invariants that previously lived only in agent-facing markdown, pruned 20 non-runtime `.agents/skills/**/*.md` documents (250.8 KB) that did not meet the preregistered blinded ablation threshold, and added a minimal tracked root `AGENTS.md` (794 B).

## Mechanical guards

- Enabled `import/no-cycle` in `.oxlintrc.json` across 31 already-acyclic `packages/*/src` and non-web `library/*/src` trees.
- Added `scripts/check-repo-invariants.mjs` (`pnpm check:invariants`, wired into CI's `style` job) with self-tests in `scripts/test/check-repo-invariants.test.mjs`, covering `library/* -> packages/server` boundaries, `packages/core/src` vendor/model/env-key isolation, banned frontend styling dependencies, public-site `GlyphIcon`/`MenuItem` isolation, `changelog/unreleased/` validation (including bilingual counterpart links), retired `PRFC-0013`, blog `raw.githubusercontent.com` image URLs, and dead `.agents/` pointers in governance docs.
- Added `packages/web/test/frontend-conventions-guard.test.ts` enforcing ratchets and AST rules for `toastError(apiErrorText(...))`, module-scope `S.*` hoisting, `<Input>`/`<Select>` direct `w-*` classes, `rounded-control` on images, bilingual function-valued string parameter parity, `cursor-pointer`, and soft `<Badge size="sm">` usage.
- Fixed drifted `<Input className="w-48">` in `library/setting/src/web/profile-section.tsx` and explicit `_level` parameter naming in `packages/web/src/lib/strings-en.ts`.

## Agent documentation cleanup

- Tracked a minimal root `AGENTS.md` directly (removed `/AGENTS.md` from `.gitignore`) and pruned the 20 non-runtime `.agents/skills/**/*.md` files while retaining the 31 runtime prompt/config templates loaded by `prose.mjs` and all executable scripts.
- Removed the unreferenced historical checklist `packages/docs/decisions/issue-293-session-fork.md` and fixed stale paths, CI command lists, and `.agents/skills/` pointers across `plugins/README.md`, `.github/CONTRIBUTING*.md`, `.github/PULL_REQUEST_TEMPLATE.md`, `changelog/README*.md`, and `rfcs/README*.md`.
