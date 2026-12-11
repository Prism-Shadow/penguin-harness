# UI rewrite

Working notes for the full rewrite of the PenguinHarness UI on the `ui-rewrite` branch of the fork. They are written for the people and the coding agents doing the rewrite.

| File | What it holds |
|---|---|
| [inventory.md](inventory.md) | The component set: the union of shadcn/ui (Base UI), LobeHub UI and the components only PenguinHarness has |
| [api-spec.md](api-spec.md) | The API contract every component follows, with shadcn/ui on Base UI as the reference |
| [site.md](site.md) | The component site: its structure copies ui.shadcn.com; its agent material copies ui.lobehub.com |
| [review-loop.md](review-loop.md) | How a change is reviewed: real screenshots, the reviewer roles, the findings format and the stop rule |
| [progress.md](progress.md) | Where the rewrite stands, phase by phase |
| [p4.md](p4.md) | P4: rewriting the app on the kit, its slices, the parity pass and the gallery |

The design language itself lives in [`packages/kit/DESIGN.md`](../../packages/kit/DESIGN.md) once Phase 1 lands.

## Phases

| Phase | Done when |
|---|---|
| P0 Inventory and API contract | inventory.md and api-spec.md are reviewed |
| P1 Design language | DESIGN.md and the specimen pages pass the review loop on real screenshots |
| P2 Component kit and site | every component in inventory.md tiers 1 and 2 has its source, demos and page |
| P3 Review loop on the kit | two review rounds in a row report no P0–P2 finding |
| P4 Rewrite the PenguinHarness UI | the parity checklist is complete and the screens pass the review loop |
| P5 CI on the fork | the new pipeline is green on the fork |

## Ground rules

- **Review on real screenshots.** A reviewer opens the rendered page in a real browser (Playwright Chromium, and the Electron shell for desktop-only surfaces), looks at the PNGs, and reports what it sees. A code-only review does not count.
- **Atomic commits, pushed as they land.** One component, one fix or one doc per commit.
- **One API.** A component that shadcn/ui has keeps shadcn/ui's name, parts and props. See api-spec.md.
- **shadcn/ui craft, our brand.** Structure and API come from shadcn/ui and LobeHub UI. The visual quality bar is ui.shadcn.com: type scale, spacing, radius, borders, surfaces, dark mode and restraint with color are measured against it side by side. What stays ours is the brand: the logo and a brand color used sparingly. Decorative colored rules and stripes are not part of the brand.
