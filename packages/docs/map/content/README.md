# Harness Map content

One file per region, named after it: `scenarios.ts`, `entrances.ts`, `capabilities.ts`, `libraries.ts`, `engine.ts`, `extensions.ts`, `rules.ts`, `repositories.ts`. Each exports `nodes: MapNodeInput[]` (`../src/types.ts`), the region's own node first, and may export `edges: MapEdge[]`. `journeys.ts` exports `journeys: Journey[]`.

- Never type what code can say: a name, a count, a default value, a version. Use a `FactRef`.
- A library, package, plugin or command is bound by `source` and placed once. Whatever has no node here is still on the map under its default place, and the map's test names it.
- An `id` is a public URL. Do not change one that has shipped.
- `repositories.ts` also writes `repositoryGuides`, how to start in each core repository, and `setup-prompt.ts` the prompt the page copies. Other repositories are not in the build: after a change run `pnpm --filter @prismshadow/penguin-docs map:check-repositories`, and let an agent follow a changed prompt in an empty folder.
