# Progress

Updated as each step lands. Newest notes at the top of each phase.

## P0 Inventory and API contract — done

- inventory.md: 69 tier-1, 48 tier-2, 7 tier-3 components (review round f1 split ClampedText and MetaLine into rows of their own, as the kit ships them, and moved Launcher to *Stays in the app*).
- api-spec.md: shadcn/ui on Base UI is the reference; structure in TSX, look in per-style CSS (`pk-*` hook classes, as shadcn/ui's `cn-*`).
- site.md, review-loop.md.

## P1 Design language — done

- packages/kit/DESIGN.md: the "Emperor" language. Ice neutrals, white sheets on a snow canvas, blue-black ink primary, emperor gold used only for the brand, the active nav marker and live state, tinted elevation instead of rings, radius by depth, Geist and Geist Mono (Chinese uses the platform face, CJK punctuation included).
- Tokens in packages/kit/src/styles/tokens.css use shadcn/ui's names plus brand, success, warning, info, the code colors and the shadow scale.

## P2 Component kit and site — built, under review

- packages/kit: 126 component files (the shadcn/ui Base UI families ported by scripts/port-shadcn.mjs, plus the LobeHub-only and PenguinHarness-only rows of inventory.md), exported flat from src/index.ts, which scripts/gen-index.mjs writes (`check:index` fails when it is stale). `KitProvider` holds every default string in en and zh. AGENTS.md and the agent skill (skills/penguin-kit, generated from the docs) ship with it.
- packages/kit-site: Vite + MDX site organized like ui.shadcn.com: 125 component pages, the Get Started pages (installation, i18n, coming from Radix, skills, llms.txt), about 700 demos, 9 blocks, 37 chart recipes, colors and tokens pages, 13 stress pages. Machine-readable docs: llms.txt, llms-full.txt, a `.md` variant of every docs page and of /charts, /blocks and /colors, and the skill at /skills.md. `?mode=`, `?lang=`, `?worst=1` and `/view/<demo>` exist for review.
- Gates, each a pnpm script: kit `test` (vitest, then `check:index`); kit-site `test` (`check:snippets` with fragments typechecked in a lenient harness, `check:links` with the served Markdown, `check:skill`, `check:served`).
- Not started: the tier-3 `a2ui` subpath; a themes route; the blocks inventory.md names that do not exist yet (session list, filter sidebar, settings page, landing hero, bento and feature grids, logo marquee, sub-page bar, dock start page).

## P3 Review loop on the kit — in progress

- Rounds r1 to r5, then f1: visual, API, a11y and edge, and motion reviewers on the rendered site, fixed by file area between rounds. f1 is being fixed.
- r1: 77 findings from four reviewers on 496 screenshots. P0s: home overflow at 390px (fixed), sidebar demo escaping its preview.

## P4 Rewrite the PenguinHarness UI — not started

## P5 CI on the fork — not started (every gate above already has a pnpm script; wiring them into CI is this step)
