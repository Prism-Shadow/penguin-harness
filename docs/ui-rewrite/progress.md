# Progress

Updated as each step lands. Newest notes at the top of each phase.

## P0 Inventory and API contract — done

- inventory.md: 65 tier-1, 42 tier-2, 7 tier-3 components.
- api-spec.md: shadcn/ui on Base UI is the reference; structure in TSX, look in per-style CSS (`pk-*` hook classes, as shadcn/ui's `cn-*`).
- site.md, review-loop.md.

## P1 Design language — done

- packages/kit/DESIGN.md: the "Emperor" language. Ice neutrals, white sheets on a snow canvas, blue-black ink primary, emperor gold used only for the brand, the active nav marker and live state, tinted elevation instead of rings, radius by depth, Mona Sans with widened headings.
- Tokens in packages/kit/src/styles/tokens.css use shadcn/ui's names plus brand, success, warning, info and the shadow scale.

## P2 Component kit and site — in progress

- packages/kit: 62 shadcn/ui Base UI families ported by scripts/port-shadcn.mjs; the look lives in styles/style-penguin.css.
- packages/kit-site: Vite + MDX site organized like ui.shadcn.com; 66 component pages, about 480 demos, home card wall, tokens page. `?mode=`, `?lang=`, `?worst=1` and `/view/<demo>` exist for review.
- Still to build: Lobe-only and PenguinHarness-only components (inventory.md tiers), the 58 AI demos set aside, blocks/charts/themes routes, docs pages, llms.txt, AGENTS.md and the kit skill, KitProvider strings.

## P3 Review loop on the kit — in progress

- r1: 77 findings from four reviewers (visual home, visual components, API, a11y + edge) on 496 screenshots. P0s: home overflow at 390px (fixed), sidebar demo escaping its preview. Fixers are working through P0–P2 by file area.

## P4 Rewrite the PenguinHarness UI — not started

## P5 CI on the fork — not started
