# @prismshadow/penguin-landing

The PenguinHarness product landing page (React + Vite + Tailwind CSS 4): bilingual (zh/en), light/dark themes, the Web App itself live in frames (the component gallery's demo app), and a local-Markdown blog (product news / release notes).

It deploys to GitHub Pages together with the [docs site](../docs) and the [component gallery](../ui-gallery) as one artifact: landing at the site root, docs under `/docs/`, the gallery under `/gallery/` (assembled by `scripts/build-site.mjs` at the repo root; the nav, footer and CTA link into `/docs/`, the nav and footer into `/gallery/`).

## Development

```bash
pnpm --filter @prismshadow/penguin-landing dev        # http://127.0.0.1:7366
pnpm --filter @prismshadow/penguin-landing build      # dist/ (with 404.html SPA fallback + .nojekyll)
pnpm --filter @prismshadow/penguin-landing typecheck
pnpm --filter @prismshadow/penguin-landing test

BASE_PATH=/ pnpm build:site                           # repo root: assemble landing + docs + gallery
pnpm --filter @prismshadow/penguin-landing preview    # serve the assembled tree
```

`BASE_PATH` controls the asset base (GitHub Pages project pages need `/<repo>/`; local default `/`). The `Docs` link resolves only in the assembled build — in plain `dev` it points at a path this dev server doesn't serve.

### Live frames

The home page shows the real Web App in frames: the component gallery's frame document (`/gallery/app.html`, the app against an in-browser demo API), opened on one of the gallery's surfaces in the site's language and mode (`src/lib/live-frame.ts`, which imports the URL builder, window sizes and routes from `packages/ui-gallery`). The assembled site serves the gallery under `/gallery/`; in `dev`, the landing server passes `/gallery/` through to the gallery's own dev server, which has to run under that base:

```bash
BASE_PATH=/gallery/ pnpm dev:gallery                  # repo root: the gallery on :7372, under /gallery/
pnpm --filter @prismshadow/penguin-landing dev        # frames and the Gallery link now resolve
```

Without the gallery running, a frame keeps its placeholder. A frame is lazy (it loads about a screen ahead of the reader) and a guest (`embed=1`): it takes no focus and passes the wheel to the page until it is clicked. On phones it shows the gallery's phone window, and without a fine pointer it is a picture only; its window bar links to the same surface in the gallery.

### Figures

The home page's downloads, plugins and stars are counted in every build (`scripts/figures/`): the app's packages on GitHub Releases plus the CLI on npm, the plugins the Plugins page lists, and the repository's stars, which the page refreshes in the browser. A source that does not answer keeps its value in `scripts/figures/committed.json`; the dev server and a build with `PENGUIN_FIGURES_OFFLINE=1` read only that file.

```bash
node packages/landing/scripts/figures/refresh.mjs    # renew the committed values (GitHub and npm)
```

### Plugins, Benchmarks and Leaderboards

At build time, `scripts/hub/` reads the local `plugins/` and the `packages/`, `experiments/` and `leaderboards/` directories in [penguin-harness-benchmark](https://github.com/Prism-Shadow/penguin-harness-benchmark). The Benchmark page links to the package’s optional `data_url`. For GitHub data repositories, the Data panel shows the root README and directory listing from the default branch. The task view shows instructions and files for a matching task directory. For an offline preview, keep the data checkouts beside the local index.

```bash
PENGUIN_BENCHMARK_REPO=/path/to/penguin-harness-benchmark pnpm --filter @prismshadow/penguin-landing dev
```

A source file that breaks its format (RFC-0001, RFC-0002, RFC-0003, RFC-0005) fails the build and names the file. Only published benchmarks and leaderboards are shown; a `draft` is skipped.

### The Harness Map kit

`map-kit/` lets a reader's Agent make a Harness Map of their own project. The site serves it under `/map-kit/`, in development too: the two guides as they are, and `map-kit.mjs`, one script that Vite builds with the tokenizer and the viewer in it (`map-kit/build.ts`). The viewer is `src/components/map` with `S` and the virtual modules taken from the page's own data, so a change to those components changes both maps. What every map says is in `src/lib/map/words.ts`; what only ours says is in the two dictionaries.

## Deployment

`.github/workflows/pages.yml` builds landing + docs + gallery and deploys on pushes to main that touch any of the three packages, `plugins/`, or the Web App and UI package the gallery frames, once a day for the benchmark repository, and on manual dispatch. First-time setup: repository Settings → Pages → Source = "GitHub Actions".

## Blog

Posts live in `content/blog/<slug>.<lang>.md` (`lang` is `zh` / `en`; the two language versions of a slug fall back to each other). Frontmatter:

```markdown
---
title: Post title
date: 2026-07-17
category: news | changelog
excerpt: One-line summary for the list page
---
```

## Screenshots

`pnpm --filter @prismshadow/penguin-landing shots` regenerates `src/assets/shots/`, pictures of a finished chat: the script ships a scripted mock LLM (speaking both Anthropic SSE and OpenAI chat-completions streams), boots the Web service on a temp data root, drives the real "build a RAG app" conversation (tools actually execute in the Workspace), then captures the finished chat page per UI language (zh/en, separate users) and mode (light/dark) in the app's default theme — `chat-<lang>-<mode>.webp`, re-encoded to WebP in Chromium to keep sizes down. Everything else on the home page is the app live, from the gallery. Prereqs: build core/server/web first, and have Playwright Chromium installed; `SHOTS_PORT` and `SHOTS_OUT_DIR` move the server and the output on a shared machine.

Part of [PenguinHarness](https://github.com/Prism-Shadow/penguin-harness) · Apache-2.0
