# @prismshadow/penguin-docs

The PenguinHarness documentation site (React + Vite + Tailwind CSS 4). Its own package, sharing the landing page's visual language: bilingual pages (zh/en), light/dark themes, a sidebar + per-page table of contents, and a "Copy Markdown" button on every page.

Live at <https://penguin.ooo/docs/>.

## Content model

Pages are local Markdown files — `content/<slug>.<zh|en>.md`, one file per page per language (missing languages fall back to the other). Frontmatter:

```markdown
---
title: Page title
description: One-line summary rendered under the title
---
```

Navigation (sections, order, prev/next) is defined once in `src/lib/nav.ts`; a vitest check (`test/content.test.ts`) keeps nav and content in sync — every navigated slug must have both language files with a title, and no orphan files may exist. Internal links are written as absolute doc paths (`[Core Interfaces](/interfaces)`).

## Harness Map

`map/` is the data of the [Harness Map](https://penguin.ooo/map/), the page on which a person sees the whole of PenguinHarness; the page itself is `packages/landing/src/pages/map/`. Structure (packages, dependencies, commands, routes, default values, counts) is read from the code by `map/src/`; `map/content/` holds only what code cannot say, one file per region. `map/src/types.ts` documents both.

```bash
pnpm --filter @prismshadow/penguin-docs exec vitest run map         # everything placed, every reference holds, within the limits
pnpm --filter @prismshadow/penguin-docs exec tsx map/src/build.ts   # map/dist/atlas.json; the landing build and dev server run it
```

A new library, package, plugin, CLI command or titled Web App page fails that test until it has a place on the map. When a count passes its limit in `map/budgets.json`, fold the new thing into an existing one, or raise the limit there with the reason, in the same pull request.

## Code pages

`references/` generates the map's deepest level, one page per kernel export, module, component, interface, HTTP route group and CLI command, read from the repository's syntax trees, with executable Twoslash samples. Deployed at <https://penguin.ooo/map/code/>; each page links back to its place on the map, and the old addresses under `/docs/reference/` forward there.

```bash
pnpm --filter @prismshadow/penguin-docs references:verify-samples
pnpm --filter @prismshadow/penguin-docs references:build
pnpm --filter @prismshadow/penguin-docs build:references
```

## Development

```bash
pnpm dev:docs                                      # http://127.0.0.1:7367 (repo root script)
pnpm --filter @prismshadow/penguin-docs build      # dist/ + per-route shells for deep links
pnpm --filter @prismshadow/penguin-docs typecheck
pnpm --filter @prismshadow/penguin-docs test
```

## Deployment

Deployed to GitHub Pages together with the landing page, Harness Map code pages and component gallery as one artifact: `scripts/build-site.mjs` (repo root) builds landing with `BASE_PATH=<base>`, docs with `BASE_PATH=<base>docs/`, the code pages (`build:references`) and the gallery with `BASE_PATH=<base>gallery/`, then copies this package's `dist/` into the landing dist under `docs/`, `references/dist/references/` under `map/code/` and the gallery's under `gallery/`. `.github/workflows/pages.yml` runs it on pushes to main touching site or API source packages.

```bash
BASE_PATH=/ pnpm build:site                        # assemble locally
pnpm --filter @prismshadow/penguin-landing preview # serve the assembled site
```

Deep links work without a 404 fallback: the post-build step copies the SPA shell to `dist/<slug>/index.html` for every content slug.

Part of [PenguinHarness](https://github.com/Prism-Shadow/penguin-harness) · Apache-2.0
