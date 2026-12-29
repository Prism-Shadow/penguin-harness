# AGENTS.md

PenguinHarness is a TypeScript monorepo: an agent SDK (`packages/core`), an HTTP server, a Web App, a CLI, a desktop shell, the sites, the domain libraries (`library/`) and one package per plugin (`plugins/`). This file says what to read before you change something. The rules are in the files it names.

If `design/AGENTS.md` exists in your checkout, read it too.

## Read first, by task

| You are changing | Read before you write code |
| --- | --- |
| A Web App screen: `packages/web/src`, `library/*/src/web`, `plugins/*/src/web` | 1. `.agents/skills/penguin-kit/SKILL.md`: components, design rules, whole screens to start from. 2. `.agents/skills/penguin-harness-frontend/SKILL.md`: how the app saves, fails, loads and speaks. 3. The pattern page for the flow |
| The component kit or its site: `packages/kit`, `packages/kit-site` | `packages/kit/AGENTS.md`, then `packages/kit/DESIGN.md` |
| A page the Web App can't draw (the start window, the server's starting page, the end of a model sign-in), or the Chrome extension's pages | `packages/outer-pages/src/index.tsx`: written with the kit like a screen, then `pnpm --filter @prismshadow/penguin-outer-pages gen`. `packages/browser-extension/pages` |
| The docs, landing or gallery site, or `packages/ui` | `.agents/skills/penguin-harness-frontend/reference/penguin-ui.md` |
| A Workbench page, the kind users' Agents build: `plugins/*/workbenches` | `plugins/agent-development/skills/penguin-plugin/SKILL.md` |
| `core`, `server`, `cli`, `desktop`, a domain library, models, tests, a release | `.agents/skills/penguin-harness-dev/SKILL.md` |
| A blog post, a docs page, landing copy | `.agents/skills/penguin-harness-writing/SKILL.md` |
| A changelog entry; an RFC | `.agents/skills/artspec-changelog/SKILL.md`; `.agents/skills/artspec-rfcs/SKILL.md` |

A pattern page answers how a flow behaves: a delete, a form, a status, a search, an approval, an empty or loading state, which surface opens. One file per flow: `plugins/agent-development/skills/penguin-plugin/kit/flows/<flow>.md`. List that folder and read the one or two that fit, also for a small change to an existing screen.

**You meet something, and want to know which part draws it?** `plugins/agent-development/skills/penguin-plugin/kit/index.md`: one line for each thing somebody meets, with the parts to use and the flow to read, each in a short file beside it. It is the same index that users' Agents get, generated from the kit's docs.

## Two component libraries

| Library | Who draws with it |
| --- | --- |
| `@prismshadow/penguin-kit` | Every Web App screen, plugin panels in `plugins/*/src/web` included, and every new Workbench page. shadcn/ui's API on Base UI |
| `@prismshadow/penguin-ui` | The docs, landing and gallery sites, and Workbench pages made before |

**Use a part as it is.** A screen or a page brings no button, field, menu or card box of its own, and changes no part from outside: no `[&…]` into it, no `!`, no CSS over it, no size, colour or shadow that isn't on our scale. **A part or a prop that is missing goes into the library first**, with its page and test, in a commit of its own; then you use it. Never draw a copy in the screen, not for one place and not for now. What stays in the screen: a value that is measured, follows the hand or follows the data (a chart's geometry, the room of a figure), and a variable that the part's page tells you to set.

The app is leaving `penguin-ui`: `library/ui-rules/old-library-limits.json` counts what it still takes from it, name by name, and `check-ui-rules.mjs` refuses one more. Take the kit's `toast`; a helper that is missing in the kit goes there first. A Workbench page imports the kit, `react`, `react-dom`, `lucide-react` and `recharts`; the server refuses the rest.

## Where a design question is answered

Read the file; no server has to run. `packages/kit/DESIGN.md` decides how things look, `.agents/skills/penguin-harness-frontend/SKILL.md` how the Web App behaves and explains itself. Where two rules differ, the one decided later wins (a decision carries its date: in `DESIGN.md`, which the kit's site publishes, as "since 2026-12-24", without who asked for it), and you correct the older one in the same change instead of leaving it. With no date, the earlier in this list wins.

1. `packages/kit/DESIGN.md`: color, type, density, focus, menus, motion, icons, voice. It is long: search its headings and read the section.
2. The pattern pages above.
3. `packages/kit-site/src/content/components/<name>.mdx`: one component, with its examples in `packages/kit-site/src/examples/`.
4. `packages/kit-site/src/blocks/`: whole screens.

The third-party skills in `.agents/skills` (`shadcn`, `impeccable`, `emil-design-eng`, `baseline-ui`, `frontend-design` and others) are for reviews. They don't know this product, so the files above win. Never run `npx shadcn add` here.

## Always

- Node 24 or later, and pnpm. Run the narrowest check that would fail for your change: one test file, one package's `typecheck`.
- After any UI change: `node scripts/check-ui-rules.mjs`. Each problem it names says what to write instead.
- A text on screen exists in Chinese and English: `packages/web/src/lib/strings.ts` and `packages/web/src/lib/strings-en.ts`, or the module's own `src/web/strings.ts`.
- A UI change is done when you have looked at it in a real browser: light and dark, Chinese and English, every width from 1440 down to 390 px with the panels beside it open, the largest text size, and a low window.
- Every frame's own work fits in 3 ms, with the animations kept: `.agents/skills/penguin-harness-frontend/SKILL.md`, "Fast".
- Every change ships its changelog pair in `changelog/unreleased/`.
- `~/.penguin/data` is a person's real data. Never point a dev server, a test or a script at it.
