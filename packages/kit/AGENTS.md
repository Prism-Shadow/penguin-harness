# AGENTS.md

Guidance for coding agents that use or change `@prismshadow/penguin-kit`, the component library. The tool `penguin-kit` (`scripts/penguin-kit.mjs`, and core's bin) builds plugins and has nothing to do with it.

## Using the kit

Read [skills/penguin-kit/SKILL.md](skills/penguin-kit/SKILL.md) before writing UI with the kit. It holds the setup, the API conventions (shadcn/ui names on Base UI: `render`, not `asChild`), the kit defaults that differ from shadcn/ui, the design rules and a catalogue of every component, with one reference file per component group. The kit site serves the same skill at `/skills.md`, every page as Markdown at `/docs/components/<slug>.md`, and an index at `/llms.txt`.

To install the skill for an agent outside this repo, copy `skills/penguin-kit/` into the agent's skills folder (`.claude/skills/`, `.agents/skills/`).

## Changing the kit

| Path | What it is |
|---|---|
| `src/components/<name>.tsx` | One component family; parts exported flat |
| `src/styles/style-penguin.css` | The look of every component (`.pk-<component>` blocks) |
| `src/styles/tokens.css` | Design tokens |
| `src/styles/theme-pack.css` | Optional host theme mappings |
| `src/themes/<id>/`, `src/themes/theme.css` | The built-in themes, and what a sheet needs to carry them. `tokens.ts` holds the names and the ids, `boot.ts` what runs before the first paint. Tests in `packages/theme-pack/test` |
| `src/fonts/` | The themes' fonts with their licences; its README says how to add one |
| `src/styles/layout.css` | Generated Tailwind candidates. Kit and app utilities share one compilation order so responsive overrides work. Run the Kit build after changing component classes and commit the refreshed sheet. |
| `DESIGN.md` | The design language; reviewers check screenshots against it |
| `../kit-site/src/content/components/<name>.mdx`, `../kit-site/src/examples/<name>-<example>.tsx` | The component's page and demos |
| `skills/penguin-kit/` | The agent skill, generated from the pages: do not edit `references/` or the `generated` blocks of `SKILL.md` by hand |

The API contract is `docs/ui-rewrite/api-spec.md` at the repo root. After changing a component, its page or DESIGN.md:

```bash
pnpm --filter @prismshadow/penguin-kit build             # emits dist/prebuilt.css too
pnpm --filter @prismshadow/penguin-kit lint:styles
pnpm --filter @prismshadow/penguin-kit check:limits
pnpm --filter @prismshadow/penguin-kit typecheck
pnpm --filter @prismshadow/penguin-kit test
pnpm --filter @prismshadow/penguin-outer-pages gen            # the pages outside the app take the new look
pnpm --filter @prismshadow/penguin-kit-site gen:skill        # regenerate the skill
pnpm --filter @prismshadow/penguin-kit-site check:skill      # fails when the skill is stale
pnpm --filter @prismshadow/penguin-kit-site check:snippets   # typechecks every snippet, the skill's included
```
