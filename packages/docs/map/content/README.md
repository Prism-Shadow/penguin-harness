# Harness Map content

One file per region, named after it: `scenarios.ts`, `entrances.ts`, `capabilities.ts`, `libraries.ts`, `engine.ts`, `extensions.ts`, `rules.ts`, `repositories.ts`. Each exports `nodes: MapNodeInput[]` (`../src/types.ts`), the region's own node first, and may export `edges: MapEdge[]`. `journeys.ts` exports `journeys: Journey[]`.

- Never type what code can say: a name, a count, a default value, a version. Use a `FactRef`.
- A library, package, plugin or command is bound by `source` and placed once. Whatever has no node here is still on the map under its default place, and the map's test names it.
- A capability says what it `owns` (paths of source; the longest one wins), its `usage` by a person and by an Agent, and its `documents` for each reader. A document counts only if all of it, or the section named after `#`, is about the capability; an empty list is shown as missing.
- A capability also has a `principle`: the one rule for a change to it, the same as in `.agents/skills/penguin-harness-dev/reference/principles.md`. The first of its `documents.person` is what the checklist shows for a person.
- A wire `repository:<name>` says that part of a capability is in another repository on the map. After adding a repository, run `pnpm --filter @prismshadow/penguin-docs map:measure-repositories`; it writes `../repositories.json`.
- After a change to a `--help` text, run `pnpm --filter @prismshadow/penguin-cli test help-size -u`; it writes `../cli-help.json`.
- A scenario has a `walk`: the `path` in one sentence, the components it passes, a prompt that walks it, and a `test`, what is `missing`, or both. Its numbers come from `scenario-results.json`.
- An `id` is a public URL. Do not change one that has shipped.
