# AGENTS.md

Guidance for coding agents that use or change `@prismshadow/penguin-kit`, the component library. The tool `penguin-kit` (`scripts/penguin-kit.mjs`, and core's bin) builds plugins and has nothing to do with it.

## Using the kit

A screen of the Web App that is new, or that imports the kit already, uses the kit. The docs, the landing page and the gallery use `@prismshadow/penguin-ui`. One screen never mixes the two.

Read [skills/penguin-kit/SKILL.md](skills/penguin-kit/SKILL.md) before writing UI with the kit: the setup, the API conventions (shadcn/ui names on Base UI: `render`, not `asChild`), the kit defaults that differ from shadcn/ui, and the design rules. Each component and each flow has a page in `plugins/agent-development/skills/penguin-plugin/kit/`; its `index.md` says which to read.

## Changing the kit

| Path | What it is |
|---|---|
| `src/components/<name>.tsx` | One component family; parts exported flat |
| `src/index.ts` | Generated: every component file (`gen:index`) |
| `src/styles/style-penguin.css` | The look of every component (`.pk-<component>` blocks) |
| `src/styles/tokens.css` | Design tokens. The springs between the `motion:springs` markers are generated (`gen:motion`) |
| `src/styles/theme-pack.css` | Optional host theme mappings |
| `src/styles/layout.css` | Generated Tailwind candidates (`build`). Kit and app utilities share one compilation order so responsive overrides work. Commit the refreshed sheet after changing component classes |
| `src/themes/<id>/`, `src/themes/theme.css` | The built-in themes, and what a sheet needs to carry them. `tokens.ts` holds the names and the ids, `boot.ts` what runs before the first paint |
| `src/workbench/` | What a page that an Agent writes gets around it. `scripts/build-workbench.mjs` builds the kit for those pages |
| `DESIGN.md` | The design language; reviewers check screenshots against it |

After changing a component or DESIGN.md:

```bash
pnpm --filter @prismshadow/penguin-kit build          # refreshes layout.css
pnpm --filter @prismshadow/penguin-kit lint:styles
pnpm --filter @prismshadow/penguin-kit typecheck
pnpm --filter @prismshadow/penguin-kit test
node packages/kit/scripts/agent-pages.mjs             # the components' pages take the new props
```

Write what changed for whoever uses it into the component's page, with an example.
